#import "HtmlParser.h"
#import "config/EnrichedConfig.h"
#import "extensions/ColorExtension.h"
#import "extensions/StringExtension.h"
#import "interfaces/AlignmentEntry.h"
#import "interfaces/CustomStyleData.h"
#import "interfaces/ImageData.h"
#import "interfaces/LinkData.h"
#import "interfaces/MentionParams.h"
#import "interfaces/StyleHeaders.h"
#import "interfaces/StylePair.h"
#import "utils/AlignmentUtils.h"

#include "GumboParser.hpp"

// Private attribute carrying a link's type (manual or automatic) through the
// internal HTML round-trip on prop changes. It is only written and read when
// preserveLinkTypes is set, so it never appears in HTML we share.
static NSString *const PreservedLinkTypeAttribute = @"data-enriched-link-type";

@implementation HtmlParser

+ (BOOL)isBlockTag:(NSString *)tagName {
  return [tagName isEqualToString:@"ul"] || [tagName isEqualToString:@"ol"] ||
         [tagName isEqualToString:@"blockquote"] ||
         [tagName isEqualToString:@"codeblock"];
}

// Tags that start a new line: block tags and the text tags that are
// paragraphs.
+ (BOOL)isLineTag:(NSString *)tagName {
  return [self isBlockTag:tagName] || [tagName isEqualToString:@"p"] ||
         [tagName isEqualToString:@"li"] || [tagName isEqualToString:@"h1"] ||
         [tagName isEqualToString:@"h2"] || [tagName isEqualToString:@"h3"] ||
         [tagName isEqualToString:@"h4"] || [tagName isEqualToString:@"h5"] ||
         [tagName isEqualToString:@"h6"];
}

/**
 * Prepares HTML for the parser by stripping layout whitespace (indentation and
 * newlines that only format the HTML source), while preserving spaces within
 * text content.
 *
 * APPROACH:
 * This function treats the HTML as having two distinct states:
 * 1. Structure Mode (Depth == 0): We are inside or between container tags (like
 * blockquote, ul, codeblock). Whitespace here is layout.
 * 2. Content Mode (Depth > 0): We are inside a text-containing tag (like p,
 * b, li). Spaces here are text content and are PRESERVED exactly as is,
 * ensuring that sentences and inline formatting remain readable. A newline in
 * text is not a line break in HTML, so it becomes a space. Our own HTML never
 * has newlines inside text tags.
 * The exception is whitespace-only text right before an opening line tag or
 * right after a closing one (e.g. `<li>  <p>a</p>  </li>`). It is layout
 * around a nested block, not text content.
 *
 * The function iterates character-by-character, using a depth counter to track
 * nesting levels of the specific tags defined in `textTags`.
 *
 * `stripLayout` YES REMOVES both kinds of layout whitespace: everything in
 * Structure Mode and the whitespace around nested line tags in Content Mode.
 * `stripLayout` NO leaves both untouched and only turns newlines in text into
 * spaces. Used for normalizer output: the normalizer already drops layout
 * whitespace, and text it leaves outside text tags is real content that we
 * don't want to strip.
 *
 * IMPORTANT:
 * The `textTags` set acts as a whitelist for "Content Mode". If you add support
 * for a new HTML tag that contains visible text (e.g., h4, h5, h6),
 * you MUST add it to the `textTags` set below.
 */
+ (NSString *)stripExtraWhiteSpacesAndNewlines:(NSString *)html
                                   stripLayout:(BOOL)stripLayout {
  NSSet *textTags =
      [NSSet setWithObjects:@"p", @"h1", @"h2", @"h3", @"h4", @"h5", @"h6",
                            @"li", @"b", @"a", @"s", @"mention", @"code", @"u",
                            @"i", @"span", nil];

  NSMutableString *output = [NSMutableString stringWithCapacity:html.length];
  NSMutableString *currentTagBuffer = [NSMutableString string];
  NSCharacterSet *whitespaceAndNewlineSet =
      [NSCharacterSet whitespaceAndNewlineCharacterSet];

  BOOL isReadingTag = NO;
  NSInteger textDepth = 0;

  // With `stripLayout`, whitespace-only text inside a text tag waits here until
  // the next tag shows whether it is text content or layout around a nested
  // block.
  NSMutableString *pendingWhitespace = [NSMutableString string];
  // Whether the text since the last tag has anything besides whitespace.
  BOOL textHasContent = NO;
  BOOL afterLineTagEnd = NO;
  NSUInteger tagStart = 0;

  for (NSUInteger i = 0; i < html.length; i++) {
    unichar c = [html characterAtIndex:i];

    if (c == '<') {
      isReadingTag = YES;
      [currentTagBuffer setString:@""];
      tagStart = output.length;
      [output appendString:@"<"];
    } else if (c == '>') {
      isReadingTag = NO;
      [output appendString:@">"];

      NSString *fullTag = [currentTagBuffer lowercaseString];

      NSString *cleanName = [fullTag
          stringByTrimmingCharactersInSet:
              [NSCharacterSet characterSetWithCharactersInString:@"/"]];
      NSArray *parts =
          [cleanName componentsSeparatedByCharactersInSet:
                         [NSCharacterSet whitespaceAndNewlineCharacterSet]];
      NSString *tagName = parts.firstObject;
      BOOL isClosing = [fullTag hasPrefix:@"/"];
      BOOL isLineTag = [self isLineTag:tagName];

      // Whitespace right after a closing line tag or right before an opening
      // one is layout. Before an inline tag or a closing tag it is content.
      if (pendingWhitespace.length > 0) {
        if (!afterLineTagEnd && (isClosing || !isLineTag)) {
          [output insertString:pendingWhitespace atIndex:tagStart];
        }
        [pendingWhitespace setString:@""];
      }
      textHasContent = NO;
      afterLineTagEnd = isClosing && isLineTag;

      if (![textTags containsObject:tagName]) {
        continue;
      }

      if (isClosing) {
        textDepth--;
        if (textDepth < 0)
          textDepth = 0;
      } else {
        // Opening tag (e.g. <h1>) -> Enter Text Mode
        // (Ignore self-closing tags like <img/> if they happen to be in the
        // list)
        if (![fullTag hasSuffix:@"/"]) {
          textDepth++;
        }
      }
    } else {
      if (isReadingTag) {
        [currentTagBuffer appendFormat:@"%C", c];
        [output appendFormat:@"%C", c];
        continue;
      }

      if (textDepth > 0) {
        unichar textChar = c == '\n' ? ' ' : c;
        if (!stripLayout || textHasContent) {
          [output appendFormat:@"%C", textChar];
        } else if ([whitespaceAndNewlineSet characterIsMember:c]) {
          [pendingWhitespace appendFormat:@"%C", textChar];
        } else {
          [output appendString:pendingWhitespace];
          [pendingWhitespace setString:@""];
          [output appendFormat:@"%C", textChar];
          textHasContent = YES;
        }
      } else {
        if (!stripLayout || ![whitespaceAndNewlineSet characterIsMember:c]) {
          [output appendFormat:@"%C", c];
        }
      }
    }
  }

  return output;
}

+ (NSString *)stringByAddingNewlinesToTag:(NSString *)tag
                                 inString:(NSString *)html
                                  leading:(BOOL)leading
                                 trailing:(BOOL)trailing {
  NSString *str = [html copy];
  if (leading) {
    NSString *formattedTag = [NSString stringWithFormat:@">%@", tag];
    NSString *formattedNewTag = [NSString stringWithFormat:@">\n%@", tag];
    str = [str stringByReplacingOccurrencesOfString:formattedTag
                                         withString:formattedNewTag];
  }
  if (trailing) {
    NSString *formattedTag = [NSString stringWithFormat:@"%@<", tag];
    NSString *formattedNewTag = [NSString stringWithFormat:@"%@\n<", tag];
    str = [str stringByReplacingOccurrencesOfString:formattedTag
                                         withString:formattedNewTag];
  }
  return str;
}

#pragma mark - External HTML normalization

/**
 * Normalizes external HTML (from Google Docs, Word, web pages, etc.) into our
 * canonical tag subset using the Gumbo-based C++ normalizer.
 *
 * Converts: strong → b, em → i, span style="font-weight:bold" → b,
 * strips unknown tags while preserving text
 */
+ (NSString *_Nullable)normalizeExternalHtml:(NSString *_Nonnull)html {
  const char *utf8 = [html UTF8String];
  if (utf8 == NULL)
    return nil;
  std::string result = GumboParser::normalizeHtml(std::string(utf8));
  if (result.empty())
    return nil;
  return [NSString stringWithUTF8String:result.c_str()];
}

+ (void)finalizeTagEntry:(NSMutableString *)tagName
               ongoingTags:(NSMutableDictionary *)ongoingTags
    initiallyProcessedTags:(NSMutableArray *)processedTags
                 plainText:(NSMutableString *)plainText
       precedingImageCount:(NSInteger *)precedingImageCount {
  NSMutableArray *tagEntry = [[NSMutableArray alloc] init];

  NSArray *tagData = ongoingTags[tagName];
  if (tagData == nil) {
    return;
  }
  NSInteger tagLocation = [((NSNumber *)tagData[0]) intValue];
  NSInteger openImageCount = [((NSNumber *)tagData[1]) intValue];
  NSInteger currentImageCount = *precedingImageCount;

  // 'plainText' doesn't contain image placeholders yet, but the final
  // NSTextStorage will, so each image adds one character that ranges here
  // must account for. 'openImageCount' (captured when the tag opened) shifts
  // the start past images finalized BEFORE this tag, while the diff against
  // 'currentImageCount' extends the length to cover images finalized INSIDE
  // it.
  NSRange tagRange = NSMakeRange(tagLocation + openImageCount,
                                 (plainText.length - tagLocation) +
                                     (currentImageCount - openImageCount));

  [tagEntry addObject:[tagName copy]];
  [tagEntry addObject:[NSValue valueWithRange:tagRange]];
  if (tagData.count > 2) {
    [tagEntry addObject:[(NSString *)tagData[2] copy]];
  }

  [processedTags addObject:tagEntry];
  [ongoingTags removeObjectForKey:tagName];

  if ([tagName isEqualToString:@"img"]) {
    (*precedingImageCount)++;
  }
}

+ (BOOL)isUlCheckboxList:(NSString *)params {
  return ([params containsString:@"data-type=\"checkbox\""] ||
          [params containsString:@"data-type='checkbox'"]);
}

+ (NSDictionary *)prepareCheckboxListStyleValue:(NSValue *)rangeValue
                                 checkboxStates:(NSDictionary *)checkboxStates {
  NSRange range = [rangeValue rangeValue];
  NSMutableDictionary *statesInRange = [[NSMutableDictionary alloc] init];

  for (NSNumber *key in checkboxStates) {
    NSUInteger pos = [key unsignedIntegerValue];
    if (pos >= range.location && pos < range.location + range.length) {
      [statesInRange setObject:checkboxStates[key] forKey:key];
    }
  }

  return statesInRange;
}

+ (NSString *_Nullable)initiallyProcessHtml:(NSString *_Nonnull)html
                          useHtmlNormalizer:(BOOL)useHtmlNormalizer {
  NSString *htmlWithoutSpaces = [self stripExtraWhiteSpacesAndNewlines:html
                                                           stripLayout:YES];
  NSString *fixedHtml = nullptr;

  // 13 is the length of "<html></html>". The length guard only applies to the
  // wrapper check; external HTML of any length goes through the normalizer.
  BOOL isWrapped = htmlWithoutSpaces.length >= 13 &&
                   [htmlWithoutSpaces hasPrefix:@"<html>"] &&
                   [htmlWithoutSpaces hasSuffix:@"</html>"];

  if (isWrapped) {
    // remove html tags, might be with newlines or without them
    fixedHtml = [htmlWithoutSpaces copy];
    // firstly remove newlined html tags if any:
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"<html>\n"
                                                     withString:@""];
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"\n</html>"
                                                     withString:@""];
    // fallback; remove html tags without their newlines
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"<html>"
                                                     withString:@""];
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"</html>"
                                                     withString:@""];

    // Additionally, try getting the content from between body tags if there
    // are some:

    // Firstly make sure there are no newlines between them.
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"<body>\n"
                                                     withString:@"<body>"];
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"\n</body>"
                                                     withString:@"</body>"];
    // Then, if there actually are body tags, use the content between them.
    NSRange openingBodyRange = [htmlWithoutSpaces rangeOfString:@"<body>"];
    NSRange closingBodyRange = [htmlWithoutSpaces rangeOfString:@"</body>"];
    if (openingBodyRange.length != 0 && closingBodyRange.length != 0) {
      NSInteger newStart = openingBodyRange.location + 6;
      NSInteger newEnd = closingBodyRange.location - 1;
      fixedHtml = [htmlWithoutSpaces
          substringWithRange:NSMakeRange(newStart, newEnd - newStart + 1)];
    }
  } else if (useHtmlNormalizer) {
    // External HTML (from Google Docs, Word, web pages, etc.)
    // Run through the Gumbo-based normalizer to convert arbitrary HTML
    // into our canonical tag subset. Gumbo already extracts the <body>.
    NSString *normalized = [self normalizeExternalHtml:html];
    if (normalized != nil) {
      // Only turn newlines inside text tags into spaces; leave everything else
      // as the normalizer wrote it.
      fixedHtml = [self stripExtraWhiteSpacesAndNewlines:normalized
                                             stripLayout:NO];
    }
  }

  // second processing - try fixing htmls with wrong newlines' setup
  if (fixedHtml != nullptr) {
    // add <br> tag wherever needed
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"<p></p>"
                                                     withString:@"<br>"];

    // remove <p> tags inside of <li>
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"<li><p>"
                                                     withString:@"<li>"];
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"</p></li>"
                                                     withString:@"</li>"];

    // change <br/> to <br>
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"<br/>"
                                                     withString:@"<br>"];

    // remove <p> tags around <br>
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"<p><br>"
                                                     withString:@"<br>"];
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"<br></p>"
                                                     withString:@"<br>"];

    // add <br> tags inside empty blockquote and codeblock tags
    fixedHtml = [fixedHtml
        stringByReplacingOccurrencesOfString:@"<blockquote></blockquote>"
                                  withString:@"<blockquote><br></"
                                             @"blockquote>"];
    fixedHtml = [fixedHtml
        stringByReplacingOccurrencesOfString:@"<codeblock></codeblock>"
                                  withString:@"<codeblock><br></codeblock>"];

    // remove empty ul and ol tags
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"<ul></ul>"
                                                     withString:@""];
    fixedHtml = [fixedHtml
        stringByReplacingOccurrencesOfString:@"<ul data-type=\"checkbox\"></ul>"
                                  withString:@""];
    fixedHtml = [fixedHtml stringByReplacingOccurrencesOfString:@"<ol></ol>"
                                                     withString:@""];

    // tags that have to be in separate lines
    fixedHtml = [self stringByAddingNewlinesToTag:@"<br>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"<ul>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"</ul>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"<ol>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"</ol>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"<blockquote>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"</blockquote>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"<codeblock>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"</codeblock>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:YES];

    // line opening tags
    fixedHtml = [self stringByAddingNewlinesToTag:@"<p>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:NO];
    fixedHtml = [self stringByAddingNewlinesToTag:@"<li>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:NO];
    fixedHtml = [self stringByAddingNewlinesToTag:@"<li checked>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:NO];
    fixedHtml = [self stringByAddingNewlinesToTag:@"<h1>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:NO];
    fixedHtml = [self stringByAddingNewlinesToTag:@"<h2>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:NO];
    fixedHtml = [self stringByAddingNewlinesToTag:@"<h3>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:NO];
    fixedHtml = [self stringByAddingNewlinesToTag:@"<h4>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:NO];
    fixedHtml = [self stringByAddingNewlinesToTag:@"<h5>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:NO];
    fixedHtml = [self stringByAddingNewlinesToTag:@"<h6>"
                                         inString:fixedHtml
                                          leading:YES
                                         trailing:NO];

    // line closing tags
    fixedHtml = [self stringByAddingNewlinesToTag:@"</p>"
                                         inString:fixedHtml
                                          leading:NO
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"</li>"
                                         inString:fixedHtml
                                          leading:NO
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"</h1>"
                                         inString:fixedHtml
                                          leading:NO
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"</h2>"
                                         inString:fixedHtml
                                          leading:NO
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"</h3>"
                                         inString:fixedHtml
                                          leading:NO
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"</h4>"
                                         inString:fixedHtml
                                          leading:NO
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"</h5>"
                                         inString:fixedHtml
                                          leading:NO
                                         trailing:YES];
    fixedHtml = [self stringByAddingNewlinesToTag:@"</h6>"
                                         inString:fixedHtml
                                          leading:NO
                                         trailing:YES];
  }

  return fixedHtml;
}

// A link is a whole word when whitespace, a line break or the edge of the
// text is on both sides.
+ (BOOL)isWholeWordLinkAt:(NSRange)plainTextRange
                   inText:(NSString *)plainText
             storageRange:(NSRange)storageRange
           imageLocations:(NSSet<NSNumber *> *)imageLocations {
  if ([imageLocations containsObject:@((NSInteger)storageRange.location - 1)] ||
      [imageLocations containsObject:@((NSInteger)NSMaxRange(storageRange))]) {
    return NO;
  }

  NSMutableCharacterSet *boundaries =
      [NSMutableCharacterSet whitespaceAndNewlineCharacterSet];
  // a zero-width space marks the start of an empty paragraph
  [boundaries addCharactersInString:@"\u200B"];

  if (plainTextRange.location > 0 &&
      ![boundaries
          characterIsMember:[plainText
                                characterAtIndex:plainTextRange.location -
                                                 1]]) {
    return NO;
  }
  NSUInteger after = NSMaxRange(plainTextRange);
  if (after < plainText.length &&
      ![boundaries characterIsMember:[plainText characterAtIndex:after]]) {
    return NO;
  }
  return YES;
}

+ (NSArray *_Nonnull)getTextAndStylesFromHtml:(NSString *_Nonnull)fixedHtml
                                       config:
                                           (EnrichedConfig *_Nullable)config {
  return [self getTextAndStylesFromHtml:fixedHtml
                                 config:config
                      preserveLinkTypes:NO];
}

+ (NSArray *_Nonnull)getTextAndStylesFromHtml:(NSString *_Nonnull)fixedHtml
                                       config:(EnrichedConfig *_Nullable)config
                            preserveLinkTypes:(BOOL)preserveLinkTypes {
  NSMutableString *plainText = [[NSMutableString alloc] initWithString:@""];
  NSMutableDictionary *ongoingTags = [[NSMutableDictionary alloc] init];
  NSMutableArray *initiallyProcessedTags = [[NSMutableArray alloc] init];
  NSMutableDictionary *checkboxStates = [[NSMutableDictionary alloc] init];
  NSMutableArray<AlignmentEntry *> *foundAlignments =
      [[NSMutableArray alloc] init];
  BOOL insideCheckboxList = NO;
  NSInteger precedingImageCount = 0;
  BOOL insideTag = NO;
  BOOL gettingTagName = NO;
  BOOL gettingTagParams = NO;
  BOOL closingTag = NO;
  BOOL lastTagWasBr = NO;
  NSMutableString *currentTagName =
      [[NSMutableString alloc] initWithString:@""];
  NSMutableString *currentTagParams =
      [[NSMutableString alloc] initWithString:@""];
  NSDictionary *htmlEntitiesDict =
      [NSString getEscapedCharactersInfoFrom:fixedHtml];

  // firstly, extract text and initially processed tags
  for (int i = 0; i < fixedHtml.length; i++) {
    NSString *currentCharacterStr =
        [fixedHtml substringWithRange:NSMakeRange(i, 1)];
    unichar currentCharacterChar = [fixedHtml characterAtIndex:i];

    if (currentCharacterChar == '<') {
      // opening the tag, mark that we are inside and getting its name
      insideTag = YES;
      gettingTagName = YES;
    } else if (currentCharacterChar == '>') {
      // finishing some tag, no longer marked as inside or getting its
      // name/params
      insideTag = NO;
      gettingTagName = NO;
      gettingTagParams = NO;

      BOOL isSelfClosing = NO;

      // Check if params ended with '/' (e.g. <img src="" />)
      if ([currentTagParams hasSuffix:@"/"]) {
        [currentTagParams
            deleteCharactersInRange:NSMakeRange(currentTagParams.length - 1,
                                                1)];
        isSelfClosing = YES;
      }

      if ([currentTagName isEqualToString:@"br"]) {
        lastTagWasBr = YES;
        // do nothing, we don't include these tags in styles
      } else if ([currentTagName isEqualToString:@"li"]) {
        if (!closingTag) {
          // Opening tag <li>
          // Track checkbox state if we're inside a checkbox list
          if (insideCheckboxList) {
            BOOL isChecked = [currentTagParams containsString:@"checked"];
            // Key by the position in the final NSTextStorage, which holds one
            // placeholder per preceding image that 'plainText' doesn't have
            // yet. This matches the image-shifted list range the states are
            // later filtered by in prepareCheckboxListStyleValue:.
            checkboxStates[@(plainText.length + precedingImageCount)] =
                @(isChecked);
          }
          // Record the start location so we can check if it's empty when
          // closing
          ongoingTags[@"li"] = @[ @(plainText.length) ];
        } else {
          // Closing tag </li>
          NSArray *tagData = ongoingTags[@"li"];
          if (tagData != nil) {
            NSInteger tagLocation = [((NSNumber *)tagData[0]) intValue];
            NSString *innerContent = [plainText substringFromIndex:tagLocation];

            // If the li is completely empty (or just contains layout newlines),
            // inject ZWS
            if ([innerContent
                    stringByTrimmingCharactersInSet:[NSCharacterSet
                                                        newlineCharacterSet]]
                    .length == 0) {
              [plainText appendString:@"\u200B"];
            }
            [ongoingTags removeObjectForKey:@"li"];
          }
        }
      } else if (!closingTag) {
        BOOL isPlainParagraph = [currentTagName isEqualToString:@"p"] &&
                                currentTagParams.length == 0;

        if (!isPlainParagraph) {
          // we finish opening tag - get its location, the current
          // precedingImageCount and optionally params and put them under tag
          // name key in ongoingTags. Storing the open-time image count lets
          // finalizeTagEntry: correctly shift the start and extend the length
          // so the range covers any images finalized between open and close.
          NSMutableArray *tagArr = [[NSMutableArray alloc] init];
          [tagArr addObject:[NSNumber numberWithInteger:plainText.length]];
          [tagArr addObject:[NSNumber numberWithInteger:precedingImageCount]];
          if (currentTagParams.length > 0) {
            [tagArr addObject:[currentTagParams copy]];
          }
          ongoingTags[currentTagName] = tagArr;

          // Check if this is a checkbox list
          if ([currentTagName isEqualToString:@"ul"] &&
              [self isUlCheckboxList:currentTagParams]) {
            insideCheckboxList = YES;
          }

          // skip one newline if it was added after opening tags that are in
          // separate lines
          if ([self isBlockTag:currentTagName] && i + 1 < fixedHtml.length &&
              [[NSCharacterSet newlineCharacterSet]
                  characterIsMember:[fixedHtml characterAtIndex:i + 1]]) {
            i += 1;
          }

          if ([currentTagName isEqualToString:@"img"]) {
            // Images have no inner text, so we manually break the <br> streak
            // here.
            lastTagWasBr = NO;
          }

          if (isSelfClosing) {
            [self finalizeTagEntry:currentTagName
                           ongoingTags:ongoingTags
                initiallyProcessedTags:initiallyProcessedTags
                             plainText:plainText
                   precedingImageCount:&precedingImageCount];
          }
        }
      } else {
        // we finish closing tags - pack tag name, tag range and optionally tag
        // params into an entry that goes inside initiallyProcessedTags

        // Check if we're closing a checkbox list by looking at the params
        if ([currentTagName isEqualToString:@"ul"] &&
            [self isUlCheckboxList:currentTagParams]) {
          insideCheckboxList = NO;
        }

        BOOL isBlockTag = [self isBlockTag:currentTagName];

        // ZWS logic for blockquote and codeblock
        BOOL needsZWS = [currentTagName isEqualToString:@"blockquote"] ||
                        [currentTagName isEqualToString:@"codeblock"];
        BOOL isEmptyBlock = NO;
        if (needsZWS) {
          NSArray *tagData = ongoingTags[currentTagName];
          if (tagData != nil) {
            NSInteger tagLoc = [tagData[0] intValue];
            NSString *inner = [plainText substringFromIndex:tagLoc];
            if ([inner stringByTrimmingCharactersInSet:[NSCharacterSet
                                                           newlineCharacterSet]]
                    .length == 0) {
              isEmptyBlock = YES;
            }
          }
        }

        // skip one newline if it was added before some closing tags that are
        // in separate lines
        if (isBlockTag && plainText.length > 0 &&
            [[NSCharacterSet newlineCharacterSet]
                characterIsMember:[plainText
                                      characterAtIndex:plainText.length - 1]]) {

          // If the last thing processed was a <br>, or the block is totally
          // empty, inject a \u200B before trimming the trailing newline to save
          // the empty line.
          if (lastTagWasBr || isEmptyBlock) {
            [plainText insertString:@"\u200B" atIndex:plainText.length - 1];
          }
          plainText = [[plainText
              substringWithRange:NSMakeRange(0, plainText.length - 1)]
              mutableCopy];
        }

        [self checkForAlignments:ongoingTags[currentTagName]
                       plainText:plainText
                 foundAlignments:foundAlignments
             precedingImageCount:precedingImageCount];
        [self finalizeTagEntry:currentTagName
                       ongoingTags:ongoingTags
            initiallyProcessedTags:initiallyProcessedTags
                         plainText:plainText
               precedingImageCount:&precedingImageCount];
      }
      // post-tag cleanup
      closingTag = NO;
      currentTagName = [[NSMutableString alloc] initWithString:@""];
      currentTagParams = [[NSMutableString alloc] initWithString:@""];
    } else {
      if (!insideTag) {
        // no tags logic - just append the right text

        // html entity on the index; use unescaped character and forward
        // iterator accordingly
        NSArray *entityInfo = htmlEntitiesDict[@(i)];
        if (entityInfo != nullptr) {
          NSString *escaped = entityInfo[0];
          // A newline written as an entity (e.g. &#10;) becomes a space.
          NSString *unescaped =
              [entityInfo[1] stringByReplacingOccurrencesOfString:@"\n"
                                                       withString:@" "];
          [plainText appendString:unescaped];
          // the iterator will forward by 1 itself
          i += escaped.length - 1;
        } else {
          [plainText appendString:currentCharacterStr];
          // Any typed character that isn't a newline breaks the <br> streak
          if (![[NSCharacterSet newlineCharacterSet]
                  characterIsMember:currentCharacterChar]) {
            lastTagWasBr = NO;
          }
        }
      } else {
        if (gettingTagName) {
          if (currentCharacterChar == ' ') {
            // no longer getting tag name - switch to params
            gettingTagName = NO;
            gettingTagParams = YES;
          } else if (currentCharacterChar == '/') {
            // mark that the tag is closing
            closingTag = YES;
          } else {
            // append next tag char
            [currentTagName appendString:currentCharacterStr];
          }
        } else if (gettingTagParams) {
          // append next tag params char
          [currentTagParams appendString:currentCharacterStr];
        }
      }
    }
  }

  // process tags into proper StyleType + StylePair values
  NSMutableArray *processedStyles = [[NSMutableArray alloc] init];
  // Tracks the number of processed images to remove their pre-generated
  // placeholder offsets from tag ranges when reading from plainText
  // (which does not contain those placeholders).
  NSInteger secondPassImageCount = 0;

  // Locations of image placeholders in the final text, used to tell whether
  // an image touches a link.
  NSMutableSet<NSNumber *> *imageLocations = [[NSMutableSet alloc] init];
  for (NSArray *arr in initiallyProcessedTags) {
    if ([(NSString *)arr[0] isEqualToString:@"img"]) {
      NSRange imageRange = ((NSValue *)arr[1]).rangeValue;
      [imageLocations addObject:@((NSInteger)imageRange.location)];
    }
  }

  for (NSArray *arr in initiallyProcessedTags) {
    NSString *tagName = (NSString *)arr[0];
    NSValue *tagRangeValue = (NSValue *)arr[1];
    NSMutableString *params = [[NSMutableString alloc] initWithString:@""];
    if (arr.count > 2) {
      [params appendString:(NSString *)arr[2]];
    }

    NSMutableArray *styleArr = [[NSMutableArray alloc] init];
    StylePair *stylePair = [[StylePair alloc] init];

    if ([tagName isEqualToString:@"b"]) {
      [styleArr addObject:@([BoldStyle getType])];
    } else if ([tagName isEqualToString:@"i"]) {
      [styleArr addObject:@([ItalicStyle getType])];
    } else if ([tagName isEqualToString:@"img"]) {
      NSRegularExpression *srcRegex =
          [NSRegularExpression regularExpressionWithPattern:@"src=\"([^\"]*)\""
                                                    options:0
                                                      error:nullptr];
      NSTextCheckingResult *match =
          [srcRegex firstMatchInString:params
                               options:0
                                 range:NSMakeRange(0, params.length)];

      if (match == nullptr) {
        continue;
      }

      NSRange srcRange = match.range;
      [styleArr addObject:@([ImageStyle getType])];
      // cut only the uri from the src="..." string
      NSString *uri =
          [params substringWithRange:NSMakeRange(srcRange.location + 5,
                                                 srcRange.length - 6)];
      ImageData *imageData = [[ImageData alloc] init];
      imageData.uri = [NSString stringByUnescapingHtmlAttribute:uri];

      NSRegularExpression *widthRegex = [NSRegularExpression
          regularExpressionWithPattern:@"width=\"([0-9.]+)\""
                               options:0
                                 error:nil];
      NSTextCheckingResult *widthMatch =
          [widthRegex firstMatchInString:params
                                 options:0
                                   range:NSMakeRange(0, params.length)];

      if (widthMatch) {
        NSString *widthString =
            [params substringWithRange:[widthMatch rangeAtIndex:1]];
        imageData.width = [widthString floatValue];
      }

      NSRegularExpression *heightRegex = [NSRegularExpression
          regularExpressionWithPattern:@"height=\"([0-9.]+)\""
                               options:0
                                 error:nil];
      NSTextCheckingResult *heightMatch =
          [heightRegex firstMatchInString:params
                                  options:0
                                    range:NSMakeRange(0, params.length)];

      if (heightMatch) {
        NSString *heightString =
            [params substringWithRange:[heightMatch rangeAtIndex:1]];
        imageData.height = [heightString floatValue];
      }

      stylePair.styleValue = imageData;
      secondPassImageCount++;
    } else if ([tagName isEqualToString:@"u"]) {
      [styleArr addObject:@([UnderlineStyle getType])];
    } else if ([tagName isEqualToString:@"s"]) {
      [styleArr addObject:@([StrikethroughStyle getType])];
    } else if ([tagName isEqualToString:@"code"]) {
      [styleArr addObject:@([InlineCodeStyle getType])];
    } else if ([tagName isEqualToString:@"a"]) {
      // the value ends at the first quote, so an attribute after href stays
      // out of the url
      NSRegularExpression *hrefRegex =
          [NSRegularExpression regularExpressionWithPattern:@"href=\"[^\"]+\""
                                                    options:0
                                                      error:nullptr];
      NSTextCheckingResult *match =
          [hrefRegex firstMatchInString:params
                                options:0
                                  range:NSMakeRange(0, params.length)];

      if (match == nullptr) {
        // same as on Android, no href (or empty href) equals no link style
        continue;
      }

      NSRange hrefRange = match.range;
      [styleArr addObject:@([LinkStyle getType])];
      // cut only the url from the href="..." string
      NSString *rawUrl =
          [params substringWithRange:NSMakeRange(hrefRange.location + 6,
                                                 hrefRange.length - 7)];
      NSString *url = [NSString stringByUnescapingHtmlAttribute:rawUrl];

      // tagRange location includes one extra offset per preceding image
      // placeholder, which don't exist in plainText. Subtract them to map
      // back to the correct plainText index.
      NSRange adjustedRange = tagRangeValue.rangeValue;
      NSRange plainTextRange = NSMakeRange(
          adjustedRange.location - secondPassImageCount, adjustedRange.length);
      NSString *text = [plainText substringWithRange:plainTextRange];

      LinkData *linkData = [[LinkData alloc] init];
      linkData.url = url;
      linkData.text = text;

      NSString *manualMarker = [NSString
          stringWithFormat:@"%@=\"manual\"", PreservedLinkTypeAttribute];
      NSString *autoMarker = [NSString
          stringWithFormat:@"%@=\"auto\"", PreservedLinkTypeAttribute];
      if (preserveLinkTypes && [params containsString:manualMarker]) {
        linkData.isManual = YES;
      } else if (preserveLinkTypes && [params containsString:autoMarker]) {
        linkData.isManual = NO;
      } else {
        // HTML doesn't say whether a link was manual or automatic, so we
        // guess.
        BOOL isAutomatic = [text isEqualToString:url] &&
                           [LinkStyle fullyMatchesLinkRegexWithConfig:url
                                                               config:config] &&
                           [self isWholeWordLinkAt:plainTextRange
                                            inText:plainText
                                      storageRange:adjustedRange
                                    imageLocations:imageLocations];
        linkData.isManual = !isAutomatic;
      }

      stylePair.styleValue = linkData;
    } else if ([tagName isEqualToString:@"mention"]) {
      [styleArr addObject:@([MentionStyle getType])];
      // extract html expression into dict using some regex
      NSMutableDictionary *paramsDict = [[NSMutableDictionary alloc] init];
      // An attribute name is anything but whitespace, quotes, "=", "<", ">"
      // and "/".
      NSString *pattern = @"([^\\s\"'=<>/]+)=(['\"])(.*?)\\2";
      NSRegularExpression *regex =
          [NSRegularExpression regularExpressionWithPattern:pattern
                                                    options:0
                                                      error:nil];

      [regex enumerateMatchesInString:params
                              options:0
                                range:NSMakeRange(0, params.length)
                           usingBlock:^(NSTextCheckingResult *_Nullable result,
                                        NSMatchingFlags flags,
                                        BOOL *_Nonnull stop) {
                             if (result.numberOfRanges == 4) {
                               NSString *key = [params
                                   substringWithRange:[result rangeAtIndex:1]];
                               key = [NSString
                                   stringByUnescapingHtmlAttribute:key];
                               NSString *rawValue = [params
                                   substringWithRange:[result rangeAtIndex:3]];
                               paramsDict[key] = [NSString
                                   stringByUnescapingHtmlAttribute:rawValue];
                             }
                           }];

      MentionParams *mentionParams = [[MentionParams alloc] init];
      mentionParams.text = paramsDict[@"text"];
      mentionParams.indicator = paramsDict[@"indicator"];

      [paramsDict removeObjectsForKeys:@[ @"text", @"indicator" ]];
      NSError *error;
      NSData *attrsData = [NSJSONSerialization dataWithJSONObject:paramsDict
                                                          options:0
                                                            error:&error];
      NSString *formattedAttrsString =
          [[NSString alloc] initWithData:attrsData
                                encoding:NSUTF8StringEncoding];
      mentionParams.attributes = formattedAttrsString;

      stylePair.styleValue = mentionParams;
    } else if ([tagName isEqualToString:@"h1"]) {
      [styleArr addObject:@([H1Style getType])];
    } else if ([tagName isEqualToString:@"h2"]) {
      [styleArr addObject:@([H2Style getType])];
    } else if ([tagName isEqualToString:@"h3"]) {
      [styleArr addObject:@([H3Style getType])];
    } else if ([tagName isEqualToString:@"h4"]) {
      [styleArr addObject:@([H4Style getType])];
    } else if ([tagName isEqualToString:@"h5"]) {
      [styleArr addObject:@([H5Style getType])];
    } else if ([tagName isEqualToString:@"h6"]) {
      [styleArr addObject:@([H6Style getType])];
    } else if ([tagName isEqualToString:@"ul"]) {
      if ([self isUlCheckboxList:params]) {
        [styleArr addObject:@([CheckboxListStyle getType])];
        stylePair.styleValue =
            [self prepareCheckboxListStyleValue:tagRangeValue
                                 checkboxStates:checkboxStates];
      } else {
        [styleArr addObject:@([UnorderedListStyle getType])];
      }
    } else if ([tagName isEqualToString:@"ol"]) {
      [styleArr addObject:@([OrderedListStyle getType])];
    } else if ([tagName isEqualToString:@"blockquote"]) {
      [styleArr addObject:@([BlockQuoteStyle getType])];
    } else if ([tagName isEqualToString:@"codeblock"]) {
      [styleArr addObject:@([CodeBlockStyle getType])];
    } else if ([tagName isEqualToString:@"span"]) {
      CustomStyleData *data = [self parseCustomStyleDataFromSpanParams:params];
      if (data == nil || data.isEmpty) {
        continue;
      }
      [styleArr addObject:@([CustomStyle getType])];
      stylePair.styleValue = data;
    } else {
      // some other external tags don't get put into the processed styles
      continue;
    }

    stylePair.rangeValue = tagRangeValue;
    [styleArr addObject:stylePair];
    [processedStyles addObject:styleArr];
  }

  return @[ plainText, processedStyles, foundAlignments ];
}

+ (NSString *)parseToHtmlFromRange:(NSRange)range
                              host:(id<EnrichedViewHost>)host {
  return [self parseToHtmlFromRange:range host:host preserveLinkTypes:NO];
}

+ (NSSet<NSNumber *> *)activeStylesInRange:(NSRange)range
                                      host:(id<EnrichedViewHost>)host {
  NSMutableSet<NSNumber *> *activeStyles =
      [[NSMutableSet<NSNumber *> alloc] init];
  for (NSNumber *type in host.stylesDict) {
    StyleBase *style = host.stylesDict[type];
    // we do not want to add <></> tags for alignment
    if ([style isKindOfClass:[AlignmentStyle class]]) {
      continue;
    }
    if ([style detect:range]) {
      [activeStyles addObject:type];
    }
  }
  return activeStyles;
}

+ (NSString *)parseToHtmlFromRange:(NSRange)range
                              host:(id<EnrichedViewHost>)host
                 preserveLinkTypes:(BOOL)preserveLinkTypes {
  NSInteger offset = range.location;
  NSString *text = [host.textView.textStorage.string substringWithRange:range];

  if (text.length == 0) {
    return @"<html>\n<p></p>\n</html>";
  }

  NSMutableString *result = [[NSMutableString alloc] initWithString:@"<html>"];
  NSSet<NSNumber *> *previousActiveStyles = [[NSSet<NSNumber *> alloc] init];
  BOOL newLine = YES;
  BOOL inUnorderedList = NO;
  BOOL inOrderedList = NO;
  BOOL inBlockQuote = NO;
  BOOL inCodeBlock = NO;
  BOOL inCheckboxList = NO;
  unichar lastCharacter = 0;
  CustomStyleData *lastCustomStyleData = nil;
  LinkData *lastLinkData = nil;

  // Active styles depend only on the character's attributes, so they are
  // detected once per attribute run instead of once per character.
  NSTextStorage *textStorage = host.textView.textStorage;
  NSCharacterSet *newlines = [NSCharacterSet newlineCharacterSet];
  NSSet<NSNumber *> *runActiveStyles = nil;
  NSRange runRange = NSMakeRange(0, 0);

  for (int i = 0; i < text.length; i++) {
    NSRange currentRange = NSMakeRange(offset + i, 1);
    unichar currentCharacterChar = [text characterAtIndex:i];
    NSString *currentCharacterStr = [text substringWithRange:NSMakeRange(i, 1)];

    if (runActiveStyles == nil ||
        !NSLocationInRange(currentRange.location, runRange)) {
      [textStorage attributesAtIndex:currentRange.location
                      effectiveRange:&runRange];
      runActiveStyles = [self activeStylesInRange:currentRange host:host];
    } else if (!newLine && ![newlines characterIsMember:currentCharacterChar] &&
               [previousActiveStyles isEqualToSet:runActiveStyles]) {
      // Same run and same paragraph as the previous character: no tag can open
      // or close here. Images never match, as they are removed from
      // previousActiveStyles once their tag is written.
      [result appendString:[NSString stringByEscapingHtml:currentCharacterStr]];
      lastCharacter = currentCharacterChar;
      continue;
    }

    NSMutableSet<NSNumber *> *currentActiveStyles =
        [runActiveStyles mutableCopy];
    NSMutableDictionary *currentActiveStylesBeginning =
        [[NSMutableDictionary alloc] init];

    for (NSNumber *type in currentActiveStyles) {
      if (![previousActiveStyles member:type]) {
        currentActiveStylesBeginning[type] = [NSNumber numberWithInt:i];
      }
    }

    if ([newlines characterIsMember:currentCharacterChar]) {
      if (newLine) {
        // we can either have an empty list item OR need to close the list and
        // put a BR in such a situation the existence of the list must be
        // checked on 0 length range, not on the newline character
        if (inOrderedList) {
          OrderedListStyle *oStyle = host.stylesDict[@(OrderedList)];
          BOOL detected = [oStyle detect:NSMakeRange(currentRange.location, 0)];
          if (detected) {
            [result appendString:@"\n<li></li>"];
          } else {
            [result appendString:@"\n</ol>\n<br>"];
            inOrderedList = NO;
          }
        } else if (inUnorderedList) {
          UnorderedListStyle *uStyle = host.stylesDict[@(UnorderedList)];
          BOOL detected = [uStyle detect:NSMakeRange(currentRange.location, 0)];
          if (detected) {
            [result appendString:@"\n<li></li>"];
          } else {
            [result appendString:@"\n</ul>\n<br>"];
            inUnorderedList = NO;
          }
        } else if (inBlockQuote) {
          BlockQuoteStyle *bqStyle = host.stylesDict[@(BlockQuote)];
          BOOL detected =
              [bqStyle detect:NSMakeRange(currentRange.location, 0)];
          if (detected) {
            [result appendString:@"\n<br>"];
          } else {
            [result appendString:@"\n</blockquote>\n<br>"];
            inBlockQuote = NO;
          }
        } else if (inCodeBlock) {
          CodeBlockStyle *cbStyle = host.stylesDict[@(CodeBlock)];
          BOOL detected =
              [cbStyle detect:NSMakeRange(currentRange.location, 0)];
          if (detected) {
            [result appendString:@"\n<br>"];
          } else {
            [result appendString:@"\n</codeblock>\n<br>"];
            inCodeBlock = NO;
          }
        } else if (inCheckboxList) {
          CheckboxListStyle *cbLStyle = host.stylesDict[@(CheckboxList)];
          BOOL detected =
              [cbLStyle detect:NSMakeRange(currentRange.location, 0)];
          if (detected) {
            BOOL checked = [cbLStyle getCheckboxStateAt:currentRange.location];
            if (checked) {
              [result appendString:@"\n<li checked></li>"];
            } else {
              [result appendString:@"\n<li></li>"];
            }
          } else {
            [result appendString:@"\n</ul>\n<br>"];
            inCheckboxList = NO;
          }
        } else {
          NSString *cssStyleString =
              [self prepareCssStyleString:currentRange.location
                             isOpeningTag:YES
                                     host:host];
          if (cssStyleString.length > 0) {
            [result appendString:[NSString stringWithFormat:@"\n<p%@></p>",
                                                            cssStyleString]];
          } else {
            [result appendString:@"\n<br>"];
          }
        }
      } else {
        // newline finishes a paragraph and all style tags need to be closed
        // we use previous styles
        NSArray<NSNumber *> *sortedEndedStyles = [previousActiveStyles
            sortedArrayUsingDescriptors:@[ [NSSortDescriptor
                                            sortDescriptorWithKey:@"intValue"
                                                        ascending:NO] ]];

        // append closing tags
        for (NSNumber *style in sortedEndedStyles) {
          if ([style isEqualToNumber:@([ImageStyle getType])]) {
            continue;
          }
          NSString *tagContent = [self tagContentForStyle:style
                                               openingTag:NO
                                                 location:currentRange.location
                                                     host:host];
          [result
              appendString:[NSString stringWithFormat:@"</%@>", tagContent]];
        }

        // append closing paragraph tag
        if ([previousActiveStyles
                containsObject:@([UnorderedListStyle getType])] ||
            [previousActiveStyles
                containsObject:@([OrderedListStyle getType])] ||
            [previousActiveStyles containsObject:@([H1Style getType])] ||
            [previousActiveStyles containsObject:@([H2Style getType])] ||
            [previousActiveStyles containsObject:@([H3Style getType])] ||
            [previousActiveStyles containsObject:@([H4Style getType])] ||
            [previousActiveStyles containsObject:@([H5Style getType])] ||
            [previousActiveStyles containsObject:@([H6Style getType])] ||
            [previousActiveStyles
                containsObject:@([BlockQuoteStyle getType])] ||
            [previousActiveStyles containsObject:@([CodeBlockStyle getType])] ||
            [previousActiveStyles
                containsObject:@([CheckboxListStyle getType])]) {
          // do nothing, proper closing paragraph tags have been already
          // appended
        } else {
          [result appendString:@"</p>"];
        }
      }

      // clear the previous styles
      previousActiveStyles = [[NSSet<NSNumber *> alloc] init];
      lastCustomStyleData = nil;
      lastLinkData = nil;

      // next character opens new paragraph
      newLine = YES;
    } else {
      // new line - open the paragraph
      if (newLine) {
        newLine = NO;

        // handle ending unordered list
        if (inUnorderedList &&
            ![currentActiveStyles
                containsObject:@([UnorderedListStyle getType])]) {
          inUnorderedList = NO;
          [result appendString:@"\n</ul>"];
        }
        // handle ending ordered list
        if (inOrderedList &&
            ![currentActiveStyles
                containsObject:@([OrderedListStyle getType])]) {
          inOrderedList = NO;
          [result appendString:@"\n</ol>"];
        }
        // handle ending blockquotes
        if (inBlockQuote && ![currentActiveStyles
                                containsObject:@([BlockQuoteStyle getType])]) {
          inBlockQuote = NO;
          [result appendString:@"\n</blockquote>"];
        }
        // handle ending codeblock
        if (inCodeBlock &&
            ![currentActiveStyles containsObject:@([CodeBlockStyle getType])]) {
          inCodeBlock = NO;
          [result appendString:@"\n</codeblock>"];
        }
        // handle ending checkbox list
        if (inCheckboxList &&
            ![currentActiveStyles
                containsObject:@([CheckboxListStyle getType])]) {
          inCheckboxList = NO;
          [result appendString:@"\n</ul>"];
        }

        NSString *cssStyleString =
            [self prepareCssStyleString:currentRange.location
                           isOpeningTag:YES
                                   host:host];

        // handle starting unordered list
        if (!inUnorderedList &&
            [currentActiveStyles
                containsObject:@([UnorderedListStyle getType])]) {
          inUnorderedList = YES;
          [result appendString:[NSString stringWithFormat:@"\n<ul%@>",
                                                          cssStyleString]];
        }
        // handle starting ordered list
        if (!inOrderedList &&
            [currentActiveStyles
                containsObject:@([OrderedListStyle getType])]) {
          inOrderedList = YES;
          [result appendString:[NSString stringWithFormat:@"\n<ol%@>",
                                                          cssStyleString]];
        }
        // handle starting blockquotes
        if (!inBlockQuote &&
            [currentActiveStyles containsObject:@([BlockQuoteStyle getType])]) {
          inBlockQuote = YES;
          [result appendString:@"\n<blockquote>"];
        }
        // handle starting codeblock
        if (!inCodeBlock &&
            [currentActiveStyles containsObject:@([CodeBlockStyle getType])]) {
          inCodeBlock = YES;
          [result appendString:@"\n<codeblock>"];
        }
        // handle starting checkbox list
        if (!inCheckboxList &&
            [currentActiveStyles
                containsObject:@([CheckboxListStyle getType])]) {
          inCheckboxList = YES;
          [result appendString:[NSString stringWithFormat:
                                             @"\n<ul data-type=\"checkbox\"%@>",
                                             cssStyleString]];
        }

        // don't add the <p> tag if some paragraph styles are present
        if ([currentActiveStyles
                containsObject:@([UnorderedListStyle getType])] ||
            [currentActiveStyles
                containsObject:@([OrderedListStyle getType])] ||
            [currentActiveStyles containsObject:@([H1Style getType])] ||
            [currentActiveStyles containsObject:@([H2Style getType])] ||
            [currentActiveStyles containsObject:@([H3Style getType])] ||
            [currentActiveStyles containsObject:@([H4Style getType])] ||
            [currentActiveStyles containsObject:@([H5Style getType])] ||
            [currentActiveStyles containsObject:@([H6Style getType])] ||
            [currentActiveStyles containsObject:@([BlockQuoteStyle getType])] ||
            [currentActiveStyles containsObject:@([CodeBlockStyle getType])] ||
            [currentActiveStyles
                containsObject:@([CheckboxListStyle getType])]) {
          [result appendString:@"\n"];
        } else {
          [result appendString:[NSString stringWithFormat:@"\n<p%@>",
                                                          cssStyleString]];
        }
      }

      // get styles that have ended
      NSMutableSet<NSNumber *> *endedStyles =
          [previousActiveStyles mutableCopy];
      [endedStyles minusSet:currentActiveStyles];

      // also finish styles that should be ended becasue they are nested in a
      // style that ended
      NSMutableSet *fixedEndedStyles = [endedStyles mutableCopy];
      NSMutableSet *stylesToBeReAdded = [[NSMutableSet alloc] init];

      for (NSNumber *style in endedStyles) {
        NSInteger styleBeginning =
            [currentActiveStylesBeginning[style] integerValue];

        for (NSNumber *activeStyle in currentActiveStyles) {
          NSInteger activeStyleBeginning =
              [currentActiveStylesBeginning[activeStyle] integerValue];

          // we end the styles that began after the currently ended style but
          // not at the "i" (cause the old style ended at exactly "i-1" also the
          // ones that began in the exact same place but are "inner" in relation
          // to them due to StyleTypeEnum integer values

          if ((activeStyleBeginning > styleBeginning &&
               activeStyleBeginning < i) ||
              (activeStyleBeginning == styleBeginning &&
               activeStyleBeginning<
                   i && [activeStyle integerValue]>[style integerValue])) {
            [fixedEndedStyles addObject:activeStyle];
            [stylesToBeReAdded addObject:activeStyle];
          }
        }
      }

      // if a style begins but there is a style inner to it that is (and was
      // previously) active, it also should be closed and readded

      // newly added styles
      NSMutableSet *newStyles = [currentActiveStyles mutableCopy];
      [newStyles minusSet:previousActiveStyles];
      // styles that were and still are active
      NSMutableSet *stillActiveStyles = [previousActiveStyles mutableCopy];
      [stillActiveStyles intersectSet:currentActiveStyles];

      for (NSNumber *style in newStyles) {
        for (NSNumber *ongoingStyle in stillActiveStyles) {
          if ([ongoingStyle integerValue] > [style integerValue]) {
            // the prev style is inner; needs to be closed and re-added later
            [fixedEndedStyles addObject:ongoingStyle];
            [stylesToBeReAdded addObject:ongoingStyle];
          }
        }
      }

      // Force close+reopen of a style that stays active but whose data
      // changed, so adjacent runs produce separate tags instead of being merged
      // into one.
      BOOL (^isContinuouslyActive)(NSNumber *) = ^BOOL(NSNumber *type) {
        return ![endedStyles member:type] &&
               [currentActiveStyles member:type] &&
               [previousActiveStyles member:type];
      };
      void (^reopenStyle)(NSNumber *) = ^(NSNumber *type) {
        [fixedEndedStyles addObject:type];
        [stylesToBeReAdded addObject:type];

        // Inner styles (e.g. bold) must also close before the tag ends and
        // reopen inside the new one, otherwise tags cross boundaries. Only
        // styles open on both sides need it: ones starting here open anyway.
        for (NSNumber *activeStyle in currentActiveStyles) {
          if ([activeStyle isEqualToNumber:type] ||
              [activeStyle isEqualToNumber:@([ImageStyle getType])] ||
              !isContinuouslyActive(activeStyle)) {
            continue;
          }
          if ([activeStyle integerValue] > [type integerValue]) {
            [fixedEndedStyles addObject:activeStyle];
            [stylesToBeReAdded addObject:activeStyle];
          }
        }
      };

      NSNumber *customType = @([CustomStyle getType]);
      if (isContinuouslyActive(customType)) {
        CustomStyle *customStyleObj =
            (CustomStyle *)host.stylesDict[customType];
        CustomStyleData *currentData =
            [customStyleObj getStoredCustomStyleDataAt:currentRange.location];
        if (![currentData isEqual:lastCustomStyleData]) {
          reopenStyle(customType);
        }
      }

      NSNumber *linkType = @([LinkStyle getType]);
      if (isContinuouslyActive(linkType)) {
        LinkData *currentLinkData = [(LinkStyle *)host.stylesDict[linkType]
            getLinkDataAt:currentRange.location];
        if (![currentLinkData isEqual:lastLinkData]) {
          reopenStyle(linkType);
        }
      }

      // they are sorted in a descending order
      NSArray<NSNumber *> *sortedEndedStyles = [fixedEndedStyles
          sortedArrayUsingDescriptors:@[ [NSSortDescriptor
                                          sortDescriptorWithKey:@"intValue"
                                                      ascending:NO] ]];

      // append closing tags
      for (NSNumber *style in sortedEndedStyles) {
        if ([style isEqualToNumber:@([ImageStyle getType])]) {
          continue;
        }
        NSString *tagContent = [self tagContentForStyle:style
                                             openingTag:NO
                                               location:currentRange.location
                                                   host:host];
        [result appendString:[NSString stringWithFormat:@"</%@>", tagContent]];
      }

      // all styles that have begun: new styles + the ones that need to be
      // re-added they are sorted in a ascending manner to properly keep tags'
      // FILO order
      [newStyles unionSet:stylesToBeReAdded];
      NSArray<NSNumber *> *sortedNewStyles = [newStyles
          sortedArrayUsingDescriptors:@[ [NSSortDescriptor
                                          sortDescriptorWithKey:@"intValue"
                                                      ascending:YES] ]];

      // append opening tags
      for (NSNumber *style in sortedNewStyles) {
        NSString *tagContent = [self tagContentForStyle:style
                                             openingTag:YES
                                               location:currentRange.location
                                                   host:host
                                      preserveLinkTypes:preserveLinkTypes];
        if ([style isEqualToNumber:@([ImageStyle getType])]) {
          [result
              appendString:[NSString stringWithFormat:@"<%@/>", tagContent]];
          [currentActiveStyles removeObject:@([ImageStyle getType])];
        } else {
          [result appendString:[NSString stringWithFormat:@"<%@>", tagContent]];
        }
      }

      // append the letter and escape it if needed
      [result appendString:[NSString stringByEscapingHtml:currentCharacterStr]];

      // track CustomStyleData for the next character's data-change check
      lastCustomStyleData =
          [(CustomStyle *)host.stylesDict[@([CustomStyle getType])]
              getStoredCustomStyleDataAt:currentRange.location];
      // and LinkData for the same check on links
      lastLinkData = [currentActiveStyles containsObject:@([LinkStyle getType])]
                         ? [(LinkStyle *)host.stylesDict[@([LinkStyle getType])]
                               getLinkDataAt:currentRange.location]
                         : nil;

      // save current styles for next character's checks
      previousActiveStyles = currentActiveStyles;
    }

    // set last character
    lastCharacter = currentCharacterChar;
  }

  if (![[NSCharacterSet newlineCharacterSet] characterIsMember:lastCharacter]) {
    // not-newline character was last - finish the paragraph
    // close all pending tags
    NSArray<NSNumber *> *sortedEndedStyles = [previousActiveStyles
        sortedArrayUsingDescriptors:@[ [NSSortDescriptor
                                        sortDescriptorWithKey:@"intValue"
                                                    ascending:NO] ]];

    // append closing tags
    for (NSNumber *style in sortedEndedStyles) {
      if ([style isEqualToNumber:@([ImageStyle getType])]) {
        continue;
      }
      NSString *tagContent =
          [self tagContentForStyle:style
                        openingTag:NO
                          location:host.textView.textStorage.string.length - 1
                              host:host];
      [result appendString:[NSString stringWithFormat:@"</%@>", tagContent]];
    }

    // finish the paragraph
    // handle ending of some paragraph styles
    if ([previousActiveStyles containsObject:@([UnorderedListStyle getType])]) {
      [result appendString:@"\n</ul>"];
    } else if ([previousActiveStyles
                   containsObject:@([OrderedListStyle getType])]) {
      [result appendString:@"\n</ol>"];
    } else if ([previousActiveStyles
                   containsObject:@([BlockQuoteStyle getType])]) {
      [result appendString:@"\n</blockquote>"];
    } else if ([previousActiveStyles
                   containsObject:@([CodeBlockStyle getType])]) {
      [result appendString:@"\n</codeblock>"];
    } else if ([previousActiveStyles
                   containsObject:@([CheckboxListStyle getType])]) {
      [result appendString:@"\n</ul>"];
    } else if ([previousActiveStyles containsObject:@([H1Style getType])] ||
               [previousActiveStyles containsObject:@([H2Style getType])] ||
               [previousActiveStyles containsObject:@([H3Style getType])] ||
               [previousActiveStyles containsObject:@([H4Style getType])] ||
               [previousActiveStyles containsObject:@([H5Style getType])] ||
               [previousActiveStyles containsObject:@([H6Style getType])]) {
      // do nothing, heading closing tag has already been appended
    } else {
      [result appendString:@"</p>"];
    }
  } else {
    // newline character was last - some paragraph styles need to be closed
    if (inUnorderedList) {
      inUnorderedList = NO;
      [result appendString:@"\n</ul>"];
    }
    if (inOrderedList) {
      inOrderedList = NO;
      [result appendString:@"\n</ol>"];
    }
    if (inBlockQuote) {
      inBlockQuote = NO;
      [result appendString:@"\n</blockquote>"];
    }
    if (inCodeBlock) {
      inCodeBlock = NO;
      [result appendString:@"\n</codeblock>"];
    }
    if (inCheckboxList) {
      inCheckboxList = NO;
      [result appendString:@"\n</ul>"];
    }
  }

  [result appendString:@"\n</html>"];

  // remove Object Replacement Characters in the very end
  [result replaceOccurrencesOfString:@"\uFFFC"
                          withString:@""
                             options:0
                               range:NSMakeRange(0, result.length)];

  // remove zero width spaces in the very end
  [result replaceOccurrencesOfString:@"\u200B"
                          withString:@""
                             options:0
                               range:NSMakeRange(0, result.length)];

  // replace empty <p></p> into <br> in the very end
  [result replaceOccurrencesOfString:@"<p></p>"
                          withString:@"<br>"
                             options:0
                               range:NSMakeRange(0, result.length)];

  return result;
}

+ (NSString *)tagContentForStyle:(NSNumber *)style
                      openingTag:(BOOL)openingTag
                        location:(NSInteger)location
                            host:(id<EnrichedViewHost>)host {
  return [self tagContentForStyle:style
                       openingTag:openingTag
                         location:location
                             host:host
                preserveLinkTypes:NO];
}

+ (NSString *)tagContentForStyle:(NSNumber *)style
                      openingTag:(BOOL)openingTag
                        location:(NSInteger)location
                            host:(id<EnrichedViewHost>)host
               preserveLinkTypes:(BOOL)preserveLinkTypes {
  NSString *cssStyleString = [self prepareCssStyleString:location
                                            isOpeningTag:openingTag
                                                    host:host];
  if ([style isEqualToNumber:@([BoldStyle getType])]) {
    return @"b";
  } else if ([style isEqualToNumber:@([ItalicStyle getType])]) {
    return @"i";
  } else if ([style isEqualToNumber:@([ImageStyle getType])]) {
    if (openingTag) {
      ImageStyle *imageStyle =
          (ImageStyle *)host.stylesDict[@([ImageStyle getType])];
      if (imageStyle != nullptr) {
        ImageData *data = [imageStyle getImageDataAt:location];
        if (data != nullptr && data.uri != nullptr) {
          NSString *escapedUri =
              [NSString stringByEscapingHtmlAttribute:data.uri];
          return [NSString
              stringWithFormat:@"img src=\"%@\" width=\"%d\" height=\"%d\"",
                               escapedUri, (int)floor(data.width),
                               (int)floor(data.height)];
        }
      }
      return @"img";
    } else {
      return @"";
    }
  } else if ([style isEqualToNumber:@([UnderlineStyle getType])]) {
    return @"u";
  } else if ([style isEqualToNumber:@([StrikethroughStyle getType])]) {
    return @"s";
  } else if ([style isEqualToNumber:@([InlineCodeStyle getType])]) {
    return @"code";
  } else if ([style isEqualToNumber:@([LinkStyle getType])]) {
    if (openingTag) {
      LinkStyle *linkStyle =
          (LinkStyle *)host.stylesDict[@([LinkStyle getType])];
      if (linkStyle != nullptr) {
        LinkData *data = [linkStyle getLinkDataAt:location];
        if (data != nullptr && data.url != nullptr) {
          NSString *escapedUrl =
              [NSString stringByEscapingHtmlAttribute:data.url];
          if (preserveLinkTypes) {
            return
                [NSString stringWithFormat:@"a %@=\"%@\" href=\"%@\"",
                                           PreservedLinkTypeAttribute,
                                           data.isManual ? @"manual" : @"auto",
                                           escapedUrl];
          }
          return [NSString stringWithFormat:@"a href=\"%@\"", escapedUrl];
        }
      }
      return @"a";
    } else {
      return @"a";
    }
  } else if ([style isEqualToNumber:@([MentionStyle getType])]) {
    if (openingTag) {
      MentionStyle *mentionStyle =
          (MentionStyle *)host.stylesDict[@([MentionStyle getType])];
      if (mentionStyle != nullptr) {
        MentionParams *params = [mentionStyle getMentionParamsAt:location];
        // attributes can theoretically be nullptr
        if (params != nullptr && params.indicator != nullptr &&
            params.text != nullptr) {
          NSMutableString *attrsStr =
              [[NSMutableString alloc] initWithString:@""];
          if (params.attributes != nullptr) {
            // turn attributes to Data and then into dict
            NSData *attrsData =
                [params.attributes dataUsingEncoding:NSUTF8StringEncoding];
            NSError *jsonError;
            NSDictionary *json =
                [NSJSONSerialization JSONObjectWithData:attrsData
                                                options:0
                                                  error:&jsonError];
            // format dict keys and values into string
            [json enumerateKeysAndObjectsUsingBlock:^(
                      id _Nonnull key, id _Nonnull obj, BOOL *_Nonnull stop) {
              NSString *escapedKey =
                  [NSString stringByEscapingHtmlAttribute:(NSString *)key];
              NSString *escapedValue =
                  [NSString stringByEscapingHtmlAttribute:(NSString *)obj];
              [attrsStr appendString:[NSString stringWithFormat:@" %@=\"%@\"",
                                                                escapedKey,
                                                                escapedValue]];
            }];
          }
          NSString *escapedText =
              [NSString stringByEscapingHtmlAttribute:params.text];
          NSString *escapedIndicator =
              [NSString stringByEscapingHtmlAttribute:params.indicator];
          return [NSString
              stringWithFormat:@"mention text=\"%@\" indicator=\"%@\"%@",
                               escapedText, escapedIndicator, attrsStr];
        }
      }
      return @"mention";
    } else {
      return @"mention";
    }
  } else if ([style isEqualToNumber:@([H1Style getType])]) {
    return [NSString stringWithFormat:@"h1%@", cssStyleString];
  } else if ([style isEqualToNumber:@([H2Style getType])]) {
    return [NSString stringWithFormat:@"h2%@", cssStyleString];
  } else if ([style isEqualToNumber:@([H3Style getType])]) {
    return [NSString stringWithFormat:@"h3%@", cssStyleString];
  } else if ([style isEqualToNumber:@([H4Style getType])]) {
    return [NSString stringWithFormat:@"h4%@", cssStyleString];
  } else if ([style isEqualToNumber:@([H5Style getType])]) {
    return [NSString stringWithFormat:@"h5%@", cssStyleString];
  } else if ([style isEqualToNumber:@([H6Style getType])]) {
    return [NSString stringWithFormat:@"h6%@", cssStyleString];
  } else if ([style isEqualToNumber:@([UnorderedListStyle getType])] ||
             [style isEqualToNumber:@([OrderedListStyle getType])]) {
    return @"li";
  } else if ([style isEqualToNumber:@([CheckboxListStyle getType])]) {
    if (openingTag) {
      CheckboxListStyle *checkboxListStyleClass =
          (CheckboxListStyle *)host.stylesDict[@([CheckboxListStyle getType])];
      BOOL checked = [checkboxListStyleClass getCheckboxStateAt:location];

      if (checked) {
        return @"li checked";
      }
      return @"li";
    } else {
      return @"li";
    }
  } else if ([style isEqualToNumber:@([BlockQuoteStyle getType])] ||
             [style isEqualToNumber:@([CodeBlockStyle getType])]) {
    // blockquotes and codeblock use <p> tags the same way lists use <li>
    return [NSString stringWithFormat:@"p%@", cssStyleString];
  } else if ([style isEqualToNumber:@([CustomStyle getType])]) {
    if (openingTag) {
      CustomStyle *customStyle =
          (CustomStyle *)host.stylesDict[@([CustomStyle getType])];
      if (customStyle != nil) {
        CustomStyleData *data =
            [customStyle getStoredCustomStyleDataAt:location];
        if (data != nil && !data.isEmpty) {
          NSMutableString *cssProps = [NSMutableString string];
          NSString *fg = [[data foregroundColor] hexString];
          NSString *bg = [[data backgroundColor] hexString];
          if (fg.length > 0) {
            [cssProps appendFormat:@"color: %@;", fg];
          }
          if (bg.length > 0) {
            if (cssProps.length > 0)
              [cssProps appendString:@" "];
            [cssProps appendFormat:@"background-color: %@;", bg];
          }
          if (data.fontSize != nil) {
            if (cssProps.length > 0)
              [cssProps appendString:@" "];
            [cssProps
                appendFormat:@"font-size: %gpx;", [data.fontSize doubleValue]];
          }
          if (data.fontFamily.length > 0) {
            if (cssProps.length > 0)
              [cssProps appendString:@" "];
            if ([data.fontFamily rangeOfString:@" "].location != NSNotFound ||
                [data.fontFamily rangeOfString:@","].location != NSNotFound) {
              // font family contains spaces or commas, wrap in single quotes
              [cssProps appendFormat:@"font-family: '%@';", data.fontFamily];
            } else {
              [cssProps appendFormat:@"font-family: %@;", data.fontFamily];
            }
          }
          if (cssProps.length > 0) {
            NSString *escapedStyle =
                [NSString stringByEscapingHtmlAttribute:cssProps];
            return
                [NSString stringWithFormat:@"span style=\"%@\"", escapedStyle];
          }
        }
      }
      return @"span";
    } else {
      return @"span";
    }
  }
  return @"";
}

+ (NSString *)prepareCssStyleString:(NSInteger)location
                       isOpeningTag:(BOOL)isOpeningTag
                               host:(id<EnrichedViewHost>)host {
  if (!isOpeningTag) {
    return @"";
  }

  NSParagraphStyle *pStyle =
      [host.textView.textStorage attribute:NSParagraphStyleAttributeName
                                   atIndex:location
                            effectiveRange:nil];
  NSString *alignStr = [AlignmentUtils cssValueForAlignment:pStyle.alignment];

  if (alignStr) {
    return [NSString stringWithFormat:@" style=\"text-align: %@\"", alignStr];
  }

  return @"";
}

+ (NSString *)firstInFontFamilyString:(NSString *)value {
  unichar quote = 0;
  for (NSUInteger i = 0; i < value.length; i++) {
    unichar c = [value characterAtIndex:i];
    if (quote != 0) {
      if (c == quote)
        quote = 0;
    } else if (c == '\'' || c == '"') {
      quote = c;
    } else if (c == ',') {
      return [value substringToIndex:i];
    }
  }
  return value;
}

+ (CustomStyleData *_Nullable)parseCustomStyleDataFromSpanParams:
    (NSString *)params {
  static NSRegularExpression *styleAttrRegex;
  static NSRegularExpression *fgRegex;
  static NSRegularExpression *bgRegex;
  static NSRegularExpression *fontSizeRegex;
  static NSRegularExpression *fontFamilyRegex;
  static dispatch_once_t onceToken;
  dispatch_once(&onceToken, ^{
    styleAttrRegex = [NSRegularExpression
        regularExpressionWithPattern:
            @"style\\s*=\\s*[\"']((?<=\")[^\"]*(?=\")|(?<=')[^']*(?='))[\"']"
                             options:NSRegularExpressionCaseInsensitive
                               error:nil];
    // Captures everything after "color:" until a semicolon or end of string
    fgRegex = [NSRegularExpression
        regularExpressionWithPattern:@"(?:^|;)\\s*color\\s*:\\s*([^;]+)"
                             options:NSRegularExpressionCaseInsensitive
                               error:nil];

    // Captures everything after "background-color:" until a semicolon or end of
    // string
    bgRegex = [NSRegularExpression
        regularExpressionWithPattern:@"background-color\\s*:\\s*([^;]+)"
                             options:NSRegularExpressionCaseInsensitive
                               error:nil];

    fontSizeRegex = [NSRegularExpression
        regularExpressionWithPattern:
            @"font-size\\s*:\\s*([0-9.]+)(?:\\s*px)?(?=\\s*;|\\s*$)"
                             options:NSRegularExpressionCaseInsensitive
                               error:nil];

    fontFamilyRegex = [NSRegularExpression
        regularExpressionWithPattern:@"font-family\\s*:\\s*([^;]+)"
                             options:NSRegularExpressionCaseInsensitive
                               error:nil];
  });

  NSTextCheckingResult *attrMatch =
      [styleAttrRegex firstMatchInString:params
                                 options:0
                                   range:NSMakeRange(0, params.length)];
  if (!attrMatch)
    return nil;

  NSString *css = [params substringWithRange:[attrMatch rangeAtIndex:1]];
  // decode entities escaped by the serializers
  css = [NSString stringByUnescapingHtmlAttribute:css];
  CustomStyleData *data = [[CustomStyleData alloc] init];

  NSTextCheckingResult *fgMatch =
      [fgRegex firstMatchInString:css
                          options:0
                            range:NSMakeRange(0, css.length)];
  if (fgMatch) {
    data.foregroundColor = [UIColor
        colorFromCSSString:[css substringWithRange:[fgMatch rangeAtIndex:1]]];
  }

  NSTextCheckingResult *bgMatch =
      [bgRegex firstMatchInString:css
                          options:0
                            range:NSMakeRange(0, css.length)];
  if (bgMatch) {
    data.backgroundColor = [UIColor
        colorFromCSSString:[css substringWithRange:[bgMatch rangeAtIndex:1]]];
  }

  NSTextCheckingResult *fontSizeMatch =
      [fontSizeRegex firstMatchInString:css
                                options:0
                                  range:NSMakeRange(0, css.length)];
  if (fontSizeMatch) {
    NSString *fontSizeString =
        [css substringWithRange:[fontSizeMatch rangeAtIndex:1]];
    double parsedFontSize = [fontSizeString doubleValue];
    if (parsedFontSize > 0) {
      data.fontSize = @(parsedFontSize);
    }
  }

  NSTextCheckingResult *fontFamilyMatch =
      [fontFamilyRegex firstMatchInString:css
                                  options:0
                                    range:NSMakeRange(0, css.length)];
  if (fontFamilyMatch) {
    NSString *fontFamilyString = [[css
        substringWithRange:[fontFamilyMatch rangeAtIndex:1]]
        stringByTrimmingCharactersInSet:[NSCharacterSet
                                            whitespaceAndNewlineCharacterSet]];

    // If font family contains a comma, use the first part e.g. "Nunito,
    // sans-serif" -> "Nunito"
    fontFamilyString = [[self firstInFontFamilyString:fontFamilyString]
        stringByTrimmingCharactersInSet:[NSCharacterSet
                                            whitespaceAndNewlineCharacterSet]];
    if (fontFamilyString.length >= 2 &&
        (([fontFamilyString hasPrefix:@"'"] &&
          [fontFamilyString hasSuffix:@"'"]) ||
         ([fontFamilyString hasPrefix:@"\""] &&
          [fontFamilyString hasSuffix:@"\""]))) {
      fontFamilyString = [fontFamilyString
          substringWithRange:NSMakeRange(1, fontFamilyString.length - 2)];
    }
    if (fontFamilyString.length > 0) {
      data.fontFamily = fontFamilyString;
    }
  }

  return data.isEmpty ? nil : data;
}

+ (void)checkForAlignments:(NSArray *)tagData
                 plainText:(NSMutableString *)plainText
           foundAlignments:(NSMutableArray<AlignmentEntry *> *)foundAlignments
       precedingImageCount:(NSInteger)precedingImageCount {
  if (tagData == nil) {
    return;
  }

  // We look at the params stored in ongoingTags
  NSString *storedParams = (tagData.count > 2) ? tagData[2] : nil;
  NSTextAlignment align =
      [AlignmentUtils alignmentFromStyleParams:storedParams];

  if (align != NSTextAlignmentNatural) {
    NSInteger startLoc = [tagData[0] integerValue];
    // Calculate range relative to plainText
    NSInteger actualStart = startLoc + precedingImageCount;
    NSInteger length = plainText.length - startLoc;

    // Empty aligned paragraphs have no characters to attach alignment to.
    if (length == 0) {
      [plainText appendString:@"\u200B"];
      length = 1;
    }

    if (length > 0) {
      AlignmentEntry *entry = [[AlignmentEntry alloc] init];
      entry.alignment = align;
      entry.range = NSMakeRange(actualStart, length);
      [foundAlignments addObject:entry];
    }
  }
}

@end
