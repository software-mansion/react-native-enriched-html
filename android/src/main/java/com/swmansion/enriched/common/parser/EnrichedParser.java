package com.swmansion.enriched.common.parser;

import android.text.Editable;
import android.text.Spannable;
import android.text.SpannableStringBuilder;
import android.text.Spanned;
import android.text.TextUtils;
import android.text.style.ParagraphStyle;
import com.swmansion.enriched.common.CustomStyle;
import com.swmansion.enriched.common.EnrichedConstants;
import com.swmansion.enriched.common.EnrichedSpanFlags;
import com.swmansion.enriched.common.LinkRegexUtils;
import com.swmansion.enriched.common.spans.EnrichedAlignmentSpan;
import com.swmansion.enriched.common.spans.EnrichedBoldSpan;
import com.swmansion.enriched.common.spans.EnrichedCheckboxListSpan;
import com.swmansion.enriched.common.spans.EnrichedCodeBlockSpan;
import com.swmansion.enriched.common.spans.EnrichedCustomStyleSpan;
import com.swmansion.enriched.common.spans.EnrichedH1Span;
import com.swmansion.enriched.common.spans.EnrichedH2Span;
import com.swmansion.enriched.common.spans.EnrichedH3Span;
import com.swmansion.enriched.common.spans.EnrichedH4Span;
import com.swmansion.enriched.common.spans.EnrichedH5Span;
import com.swmansion.enriched.common.spans.EnrichedH6Span;
import com.swmansion.enriched.common.spans.EnrichedImageSpan;
import com.swmansion.enriched.common.spans.EnrichedInlineCodeSpan;
import com.swmansion.enriched.common.spans.EnrichedItalicSpan;
import com.swmansion.enriched.common.spans.EnrichedLinkSpan;
import com.swmansion.enriched.common.spans.EnrichedMentionSpan;
import com.swmansion.enriched.common.spans.EnrichedOrderedListSpan;
import com.swmansion.enriched.common.spans.EnrichedStrikeThroughSpan;
import com.swmansion.enriched.common.spans.EnrichedUnderlineSpan;
import com.swmansion.enriched.common.spans.EnrichedUnorderedListSpan;
import com.swmansion.enriched.common.spans.interfaces.EnrichedBlockSpan;
import com.swmansion.enriched.common.spans.interfaces.EnrichedInlineSpan;
import com.swmansion.enriched.common.spans.interfaces.EnrichedParagraphSpan;
import com.swmansion.enriched.common.spans.interfaces.EnrichedSpan;
import com.swmansion.enriched.common.spans.interfaces.EnrichedZeroWidthSpaceSpan;
import java.io.IOException;
import java.io.StringReader;
import java.util.HashMap;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.ccil.cowan.tagsoup.HTMLSchema;
import org.ccil.cowan.tagsoup.Parser;
import org.xml.sax.Attributes;
import org.xml.sax.ContentHandler;
import org.xml.sax.InputSource;
import org.xml.sax.Locator;
import org.xml.sax.SAXException;
import org.xml.sax.SAXNotRecognizedException;
import org.xml.sax.SAXNotSupportedException;
import org.xml.sax.XMLReader;

/**
 * Most of the code in this file is copied from the Android source code and adjusted to our needs.
 * For the reference see <a
 * href="https://android.googlesource.com/platform/frameworks/base/+/refs/heads/master/core/java/android/text/Html.java">docs</a>
 */
public class EnrichedParser {
  /** Retrieves images for HTML &lt;img&gt; tags. */
  private EnrichedParser() {}

  /**
   * Lazy initialization holder for HTML parser. This class will a) be preloaded by the zygote, or
   * b) not loaded until absolutely necessary.
   */
  private static class HtmlParser {
    // HTMLSchema isn't thread-safe and fromHtml runs on both the UI and layout threads.
    private static final ThreadLocal<HTMLSchema> schema =
        new ThreadLocal<HTMLSchema>() {
          @Override
          protected HTMLSchema initialValue() {
            return new HTMLSchema();
          }
        };
  }

  public static <T> Spanned fromHtml(String source, T style, EnrichedSpanFactory<T> spanFactory) {
    return fromHtml(source, style, spanFactory, null);
  }

  public static <T> Spanned fromHtml(
      String source, T style, EnrichedSpanFactory<T> spanFactory, Pattern linkRegex) {
    Parser parser = new Parser();
    try {
      parser.setProperty(Parser.schemaProperty, HtmlParser.schema.get());
    } catch (SAXNotRecognizedException | SAXNotSupportedException e) {
      // Should not happen.
      throw new RuntimeException(e);
    }
    HtmlToSpannedConverter converter =
        new HtmlToSpannedConverter(source, style, parser, spanFactory, linkRegex);
    return converter.convert();
  }

  public static String toHtml(Spanned text) {
    StringBuilder out = new StringBuilder();
    withinHtml(out, text);
    String outString = out.toString();

    // Codeblocks and blockquotes appends a newline character by default, so we have to remove it
    String normalizedCodeBlock = outString.replaceAll("</codeblock>\\n<br>", "</codeblock>");
    String normalizedBlockQuote =
        normalizedCodeBlock.replaceAll("</blockquote>\\n<br>", "</blockquote>");

    // Replace empty <p> tags with <br>, except when they carry text-align
    String normalizedHtml =
        normalizedBlockQuote.replaceAll("<p(?![^>]*text-align\\s*:)[^>]*></p>", "<br>");

    return "<html>\n" + normalizedHtml + "</html>";
  }

  public static String toHtmlWithDefault(CharSequence text) {
    if (text instanceof Spanned) {
      return toHtml((Spanned) text);
    }
    return "<html>\n<p></p>\n</html>";
  }

  /** Returns an HTML escaped representation of the given plain text. */
  public static String escapeHtml(CharSequence text) {
    StringBuilder out = new StringBuilder();
    withinStyle(out, text, 0, text.length());
    return out.toString();
  }

  private static void withinHtml(StringBuilder out, Spanned text) {
    withinDiv(out, text, 0, text.length());
  }

  private static void withinDiv(StringBuilder out, Spanned text, int start, int end) {
    int next;
    for (int i = start; i < end; i = next) {
      next = text.nextSpanTransition(i, end, EnrichedBlockSpan.class);
      EnrichedBlockSpan[] blocks = text.getSpans(i, next, EnrichedBlockSpan.class);
      String tag = "unknown";
      if (blocks.length > 0) {
        tag = blocks[0] instanceof EnrichedCodeBlockSpan ? "codeblock" : "blockquote";
      }

      // Each block appends a newline by default.
      // If we set up a new block, we have to remove the last  character.
      if (out.length() >= 5 && out.substring(out.length() - 5).equals("<br>\n")) {
        out.replace(out.length() - 5, out.length(), "");
      }

      for (EnrichedBlockSpan ignored : blocks) {
        out.append("<").append(tag).append(">\n");
      }
      withinBlock(out, text, i, next);
      for (EnrichedBlockSpan ignored : blocks) {
        out.append("</").append(tag).append(">\n");
      }
    }
  }

  private static String getAlignmentStyleAttr(Spanned text, int start, int end) {
    EnrichedAlignmentSpan[] spans = text.getSpans(start, end, EnrichedAlignmentSpan.class);
    if (spans.length == 0) return "";
    String cssValue = spans[0].getCssValue();
    if (cssValue.equals("auto")) return "";
    return " style=\"text-align: " + cssValue + "\"";
  }

  private static String getBlockTag(EnrichedParagraphSpan[] spans) {
    for (EnrichedParagraphSpan span : spans) {
      if (span instanceof EnrichedUnorderedListSpan) {
        return "ul";
      } else if (span instanceof EnrichedOrderedListSpan) {
        return "ol";
      } else if (span instanceof EnrichedCheckboxListSpan) {
        return "ul data-type=\"checkbox\"";
      } else if (span instanceof EnrichedH1Span) {
        return "h1";
      } else if (span instanceof EnrichedH2Span) {
        return "h2";
      } else if (span instanceof EnrichedH3Span) {
        return "h3";
      } else if (span instanceof EnrichedH4Span) {
        return "h4";
      } else if (span instanceof EnrichedH5Span) {
        return "h5";
      } else if (span instanceof EnrichedH6Span) {
        return "h6";
      }
    }

    return "p";
  }

  private static void withinBlock(StringBuilder out, Spanned text, int start, int end) {
    boolean isInUlList = false;
    boolean isInOlList = false;
    boolean isInCheckboxList = false;

    int next;
    for (int i = start; i <= end; i = next) {
      next = TextUtils.indexOf(text, '\n', i, end);
      if (next < 0) {
        next = end;
      }
      if (next == i) {
        if (isInUlList) {
          // Current paragraph is no longer a list item; close the previously opened list
          isInUlList = false;
          out.append("</ul>\n");
        } else if (isInOlList) {
          // Current paragraph is no longer a list item; close the previously opened list
          isInOlList = false;
          out.append("</ol>\n");
        } else if (isInCheckboxList) {
          // Current paragraph is no longer a list item; close the previously opened list
          isInCheckboxList = false;
          out.append("</ul>\n");
        }
        out.append("<br>\n");
      } else {
        EnrichedParagraphSpan[] paragraphStyles =
            text.getSpans(i, next, EnrichedParagraphSpan.class);
        String tag = getBlockTag(paragraphStyles);
        boolean isUlListItem = tag.equals("ul");
        boolean isOlListItem = tag.equals("ol");
        boolean isCheckboxListItem = tag.equals("ul data-type=\"checkbox\"");

        if (isInUlList && !isUlListItem) {
          // Current paragraph is no longer a list item; close the previously opened list
          isInUlList = false;
          out.append("</ul>\n");
        } else if (isInOlList && !isOlListItem) {
          // Current paragraph is no longer a list item; close the previously opened list
          isInOlList = false;
          out.append("</ol>\n");
        } else if (isInCheckboxList && !isCheckboxListItem) {
          // Current paragraph is no longer a list item; close the previously opened list
          isInCheckboxList = false;
          out.append("</ul>\n");
        }

        if (isUlListItem && !isInUlList) {
          // Current paragraph is the first item in a list
          isInUlList = true;
          out.append("<ul").append(getAlignmentStyleAttr(text, i, next)).append(">\n");
        } else if (isOlListItem && !isInOlList) {
          // Current paragraph is the first item in a list
          isInOlList = true;
          out.append("<ol").append(getAlignmentStyleAttr(text, i, next)).append(">\n");
        } else if (isCheckboxListItem && !isInCheckboxList) {
          // Current paragraph is the first item in a list
          isInCheckboxList = true;
          out.append("<ul data-type=\"checkbox\"")
              .append(getAlignmentStyleAttr(text, i, next))
              .append(">\n");
        }

        boolean isList = isUlListItem || isOlListItem || isCheckboxListItem;
        String tagType = isList ? "li" : tag;

        out.append("<");
        out.append(tagType);

        // Add alignment style to non-list paragraph/heading tags
        if (!isList) {
          out.append(getAlignmentStyleAttr(text, i, next));
        }

        if (isCheckboxListItem) {
          EnrichedCheckboxListSpan[] checkboxSpans =
              text.getSpans(i, next, EnrichedCheckboxListSpan.class);
          if (checkboxSpans.length > 0) {
            boolean isChecked = checkboxSpans[0].isChecked();
            if (isChecked) out.append(" checked");
          }
        }

        out.append(">");
        withinParagraph(out, text, i, next);
        out.append("</");
        out.append(tagType);
        out.append(">\n");
        if (next == end && isInUlList) {
          isInUlList = false;
          out.append("</ul>\n");
        } else if (next == end && isInOlList) {
          isInOlList = false;
          out.append("</ol>\n");
        } else if (next == end && isInCheckboxList) {
          isInCheckboxList = false;
          out.append("</ul>\n");
        }
      }
      next++;
    }
  }

  private static void withinParagraph(StringBuilder out, Spanned text, int start, int end) {
    int next;
    for (int i = start; i < end; i = next) {
      next = text.nextSpanTransition(i, end, EnrichedInlineSpan.class);
      EnrichedInlineSpan[] style = text.getSpans(i, next, EnrichedInlineSpan.class);
      for (int j = 0; j < style.length; j++) {
        if (style[j] instanceof EnrichedBoldSpan) {
          out.append("<b>");
        }
        if (style[j] instanceof EnrichedItalicSpan) {
          out.append("<i>");
        }
        if (style[j] instanceof EnrichedUnderlineSpan) {
          out.append("<u>");
        }
        if (style[j] instanceof EnrichedInlineCodeSpan) {
          out.append("<code>");
        }
        if (style[j] instanceof EnrichedStrikeThroughSpan) {
          out.append("<s>");
        }
        if (style[j] instanceof EnrichedLinkSpan) {
          out.append("<a href=\"");
          out.append(escapeAttribute(((EnrichedLinkSpan) style[j]).getUrl()));
          out.append("\">");
        }
        if (style[j] instanceof EnrichedMentionSpan) {
          out.append("<mention text=\"");
          out.append(escapeAttribute(((EnrichedMentionSpan) style[j]).getText()));
          out.append("\"");

          out.append(" indicator=\"");
          out.append(escapeAttribute(((EnrichedMentionSpan) style[j]).getIndicator()));
          out.append("\"");

          Map<String, String> attributes = ((EnrichedMentionSpan) style[j]).getAttributes();
          for (Map.Entry<String, String> entry : attributes.entrySet()) {
            out.append(" ");
            out.append(entry.getKey());
            out.append("=\"");
            out.append(escapeAttribute(entry.getValue()));
            out.append("\"");
          }

          out.append(">");
        }
        if (style[j] instanceof EnrichedImageSpan) {
          out.append("<img src=\"");
          out.append(escapeAttribute(((EnrichedImageSpan) style[j]).getSource()));
          out.append("\"");

          out.append(" width=\"");
          out.append(((EnrichedImageSpan) style[j]).getWidth());
          out.append("\"");

          out.append(" height=\"");
          out.append(((EnrichedImageSpan) style[j]).getHeight());

          out.append("\"/>");
          // Don't output the placeholder character underlying the image.
          i = next;
        }
        if (style[j] instanceof EnrichedCustomStyleSpan) {
          EnrichedCustomStyleSpan cs = (EnrichedCustomStyleSpan) style[j];
          Integer fgColor = cs.getForegroundColor();
          Integer bgColor = cs.getBackgroundColor();
          Float fontSize = cs.getFontSize();
          String fontFamily = cs.getFontFamily();
          if (!cs.toCustomStyle().isEmpty()) {
            StringBuilder cssProps = new StringBuilder();
            if (fgColor != null) {
              cssProps
                  .append("color: ")
                  .append(EnrichedColorParser.colorToHex(fgColor))
                  .append(";");
            }
            if (bgColor != null) {
              if (cssProps.length() > 0) cssProps.append(" ");
              cssProps
                  .append("background-color: ")
                  .append(EnrichedColorParser.colorToHex(bgColor))
                  .append(";");
            }
            if (fontSize != null) {
              if (cssProps.length() > 0) cssProps.append(" ");
              cssProps.append("font-size: ").append(formatCssFontSizeValue(fontSize)).append("px;");
            }
            if (fontFamily != null && !fontFamily.isEmpty()) {
              if (cssProps.length() > 0) cssProps.append(" ");
              if (fontFamily.indexOf(' ') >= 0 || fontFamily.indexOf(',') >= 0) {
                cssProps.append("font-family: '").append(fontFamily).append("';");
              } else {
                cssProps.append("font-family: ").append(fontFamily).append(";");
              }
            }
            out.append("<span style=\"").append(escapeAttribute(cssProps.toString())).append("\">");
          } else {
            out.append("<span>");
          }
        }
      }
      withinStyle(out, text, i, next);
      for (int j = style.length - 1; j >= 0; j--) {
        if (style[j] instanceof EnrichedLinkSpan) {
          out.append("</a>");
        }
        if (style[j] instanceof EnrichedMentionSpan) {
          out.append("</mention>");
        }
        if (style[j] instanceof EnrichedStrikeThroughSpan) {
          out.append("</s>");
        }
        if (style[j] instanceof EnrichedUnderlineSpan) {
          out.append("</u>");
        }
        if (style[j] instanceof EnrichedInlineCodeSpan) {
          out.append("</code>");
        }
        if (style[j] instanceof EnrichedBoldSpan) {
          out.append("</b>");
        }
        if (style[j] instanceof EnrichedItalicSpan) {
          out.append("</i>");
        }
        if (style[j] instanceof EnrichedCustomStyleSpan) {
          out.append("</span>");
        }
      }
    }
  }

  private static void withinStyle(StringBuilder out, CharSequence text, int start, int end) {
    for (int i = start; i < end; i++) {
      char c = text.charAt(i);
      if (c == EnrichedConstants.ZWS) {
        // Do not output zero-width space characters.
        continue;
      } else if (c == '<') {
        out.append("&lt;");
      } else if (c == '>') {
        out.append("&gt;");
      } else if (c == '&') {
        out.append("&amp;");
      } else if (c >= 0xD800 && c <= 0xDFFF) {
        if (c < 0xDC00 && i + 1 < end) {
          char d = text.charAt(i + 1);
          if (d >= 0xDC00 && d <= 0xDFFF) {
            i++;
            int codepoint = 0x010000 | (int) c - 0xD800 << 10 | (int) d - 0xDC00;
            out.append("&#").append(codepoint).append(";");
          }
        }
      } else if (c > 0x7E || c < ' ') {
        out.append("&#").append((int) c).append(";");
      } else {
        out.append(c);
      }
    }
  }

  /** Escapes a value so it can be safely placed inside a double-quoted HTML attribute. */
  private static String escapeAttribute(String value) {
    if (value == null) return null;
    return value
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;");
  }

  private static String formatCssFontSizeValue(float fontSize) {
    if (fontSize == Math.rint(fontSize) && !Float.isInfinite(fontSize)) {
      return String.valueOf((int) fontSize);
    }
    return String.valueOf(fontSize);
  }
}

class HtmlToSpannedConverter<T> implements ContentHandler {
  private final EnrichedSpanFactory<T> mSpanFactory;
  private final T mStyle;
  private final String mSource;
  private final XMLReader mReader;
  private final SpannableStringBuilder mSpannableStringBuilder;
  private final Pattern mLinkRegex;
  // Depth of tags that hold text. Whitespace outside of them is layout only.
  private int mTextTagDepth = 0;
  // Whitespace-only text inside a text tag waits here until the next tag shows whether it is
  // text content or layout around a nested line tag.
  private final StringBuilder mPendingWhitespace = new StringBuilder();
  private boolean mAfterLineTagEnd = false;
  private int currentOrderedListItemIndex = 0;
  private boolean isInOrderedList = false;
  private boolean isInCheckboxList = false;
  private boolean isEmptyTag = false;
  private String currentListAlignmentCssValue = null;

  private static final Pattern CSS_ALIGNMENT_PATTERN =
      Pattern.compile("text-align\\s*:\\s*(left|center|right)", Pattern.CASE_INSENSITIVE);

  private static final Pattern CSS_FG_PATTERN =
      Pattern.compile("(?:^|;)\\s*(?<!background-)color\\s*:\\s*([^;]+)", Pattern.CASE_INSENSITIVE);

  private static final Pattern CSS_BG_PATTERN =
      Pattern.compile("background-color\\s*:\\s*([^;]+)", Pattern.CASE_INSENSITIVE);

  private static final Pattern CSS_FONT_SIZE_PATTERN =
      Pattern.compile(
          "font-size\\s*:\\s*([0-9.]+)(?:\\s*px)?(?=\\s*;|\\s*$)", Pattern.CASE_INSENSITIVE);

  private static final Pattern CSS_FONT_FAMILY_PATTERN =
      Pattern.compile("font-family\\s*:\\s*([^;]+)", Pattern.CASE_INSENSITIVE);

  private static String parseCssAlignmentValue(Attributes attributes) {
    String style = attributes.getValue("", "style");
    if (style == null) return null;
    Matcher m = CSS_ALIGNMENT_PATTERN.matcher(style);
    return m.find() ? m.group(1).toLowerCase() : null;
  }

  private static void pushAlignmentMark(Editable text, Attributes attributes) {
    String cssValue = parseCssAlignmentValue(attributes);
    if (cssValue != null) {
      start(text, new Alignment(cssValue));
    }
  }

  public HtmlToSpannedConverter(
      String source,
      T style,
      Parser parser,
      EnrichedSpanFactory<T> spanFactory,
      Pattern linkRegex) {
    mStyle = style;
    mSource = source;
    mSpannableStringBuilder = new SpannableStringBuilder();
    mReader = parser;
    mSpanFactory = spanFactory;
    mLinkRegex = linkRegex;
  }

  private static boolean isTextTag(String tag) {
    return tag.equalsIgnoreCase("p")
        || tag.equalsIgnoreCase("li")
        || tag.equalsIgnoreCase("h1")
        || tag.equalsIgnoreCase("h2")
        || tag.equalsIgnoreCase("h3")
        || tag.equalsIgnoreCase("h4")
        || tag.equalsIgnoreCase("h5")
        || tag.equalsIgnoreCase("h6");
  }

  // Tags that start a new line: the paragraph text tags and the block tags that contain them.
  // Whitespace around them inside a text tag is layout only.
  private static boolean isLineTag(String tag) {
    return isTextTag(tag)
        || tag.equalsIgnoreCase("ul")
        || tag.equalsIgnoreCase("ol")
        || tag.equalsIgnoreCase("blockquote")
        || tag.equalsIgnoreCase("codeblock");
  }

  private static boolean isWhitespaceOnly(char[] ch, int start, int length) {
    for (int i = start; i < start + length; i++) {
      char c = ch[i];
      if (c != ' ' && c != '\n' && c != '\t' && c != '\r') return false;
    }
    return true;
  }

  public Spanned convert() {
    mReader.setContentHandler(this);
    try {
      mReader.parse(new InputSource(new StringReader(mSource)));
    } catch (IOException e) {
      // We are reading from a string. There should not be IO problems.
      throw new RuntimeException(e);
    } catch (SAXException e) {
      // TagSoup doesn't throw parse exceptions.
      throw new RuntimeException(e);
    }
    // Fix flags and range for paragraph-type markup.
    Object[] obj =
        mSpannableStringBuilder.getSpans(0, mSpannableStringBuilder.length(), ParagraphStyle.class);
    for (int i = 0; i < obj.length; i++) {
      int start = mSpannableStringBuilder.getSpanStart(obj[i]);
      int end = mSpannableStringBuilder.getSpanEnd(obj[i]);
      // If the last line of the range is blank, back off by one.
      if (end - 2 >= 0) {
        if (mSpannableStringBuilder.charAt(end - 1) == '\n'
            && mSpannableStringBuilder.charAt(end - 2) == '\n') {
          end--;
        }
      }
      if (end == start) {
        mSpannableStringBuilder.removeSpan(obj[i]);
      } else {
        mSpannableStringBuilder.setSpan(obj[i], start, end, EnrichedSpanFlags.forSpan(obj[i]));
      }
    }

    // Assign zero-width space character to the proper spans.
    EnrichedZeroWidthSpaceSpan[] zeroWidthSpaceSpans =
        mSpannableStringBuilder.getSpans(
            0, mSpannableStringBuilder.length(), EnrichedZeroWidthSpaceSpan.class);
    for (EnrichedZeroWidthSpaceSpan zeroWidthSpaceSpan : zeroWidthSpaceSpans) {
      int start = mSpannableStringBuilder.getSpanStart(zeroWidthSpaceSpan);
      int end = mSpannableStringBuilder.getSpanEnd(zeroWidthSpaceSpan);

      if (mSpannableStringBuilder.charAt(start) != EnrichedConstants.ZWS) {
        // Collect spans before inserting ZWS. SPAN_EXCLUSIVE_EXCLUSIVE spans will
        // shift to start+1. We must re-anchor them back to `start` to prevent
        // the loop from processing them again and inserting duplicate ZWS.
        EnrichedSpan[] colocated =
            mSpannableStringBuilder.getSpans(start, start + 1, EnrichedSpan.class);

        mSpannableStringBuilder.insert(start, EnrichedConstants.ZWS_STRING);
        end++;

        for (EnrichedSpan span : colocated) {
          if (span == zeroWidthSpaceSpan) continue;
          // Only re-anchor spans that actually shifted.
          // Skip overlapping or INCLUSIVE spans that kept their original start.
          if (mSpannableStringBuilder.getSpanStart(span) != start + 1) continue;
          int spanEnd = mSpannableStringBuilder.getSpanEnd(span);
          mSpannableStringBuilder.removeSpan(span);
          mSpannableStringBuilder.setSpan(span, start, spanEnd, EnrichedSpanFlags.forSpan(span));
        }
      }

      mSpannableStringBuilder.removeSpan(zeroWidthSpaceSpan);
      mSpannableStringBuilder.setSpan(
          zeroWidthSpaceSpan, start, end, EnrichedSpanFlags.forSpan(zeroWidthSpaceSpan));
    }

    demoteAutomaticLinksThatAreNotWholeWords();

    return mSpannableStringBuilder;
  }

  private void handleStartTag(String tag, Attributes attributes) {
    if (tag.equalsIgnoreCase("br")) {
      // We don't need to handle this. TagSoup will ensure that there's a </br> for each <br>
      // so we can safely emit the linebreaks when we handle the close tag.
    } else if (tag.equalsIgnoreCase("p")) {
      isEmptyTag = true;
      startBlockElement(mSpannableStringBuilder);
      pushAlignmentMark(mSpannableStringBuilder, attributes);
    } else if (tag.equalsIgnoreCase("ul")) {
      isInOrderedList = false;
      String dataType = attributes.getValue("", "data-type");
      isInCheckboxList = "checkbox".equals(dataType);
      currentListAlignmentCssValue = parseCssAlignmentValue(attributes);
      startBlockElement(mSpannableStringBuilder);
    } else if (tag.equalsIgnoreCase("ol")) {
      isInOrderedList = true;
      currentOrderedListItemIndex = 0;
      currentListAlignmentCssValue = parseCssAlignmentValue(attributes);
      startBlockElement(mSpannableStringBuilder);
    } else if (tag.equalsIgnoreCase("li")) {
      isEmptyTag = true;
      startLi(mSpannableStringBuilder, attributes);
    } else if (tag.equalsIgnoreCase("b")) {
      start(mSpannableStringBuilder, new Bold());
    } else if (tag.equalsIgnoreCase("i")) {
      start(mSpannableStringBuilder, new Italic());
    } else if (tag.equalsIgnoreCase("blockquote")) {
      isEmptyTag = true;
      startBlockquote(mSpannableStringBuilder);
    } else if (tag.equalsIgnoreCase("codeblock")) {
      isEmptyTag = true;
      startCodeBlock(mSpannableStringBuilder);
    } else if (tag.equalsIgnoreCase("a")) {
      startA(mSpannableStringBuilder, attributes);
    } else if (tag.equalsIgnoreCase("u")) {
      start(mSpannableStringBuilder, new Underline());
    } else if (tag.equalsIgnoreCase("s")) {
      start(mSpannableStringBuilder, new Strikethrough());
    } else if (tag.equalsIgnoreCase("strike")) {
      start(mSpannableStringBuilder, new Strikethrough());
    } else if (tag.equalsIgnoreCase("h1")) {
      startHeading(mSpannableStringBuilder, 1);
      pushAlignmentMark(mSpannableStringBuilder, attributes);
    } else if (tag.equalsIgnoreCase("h2")) {
      startHeading(mSpannableStringBuilder, 2);
      pushAlignmentMark(mSpannableStringBuilder, attributes);
    } else if (tag.equalsIgnoreCase("h3")) {
      startHeading(mSpannableStringBuilder, 3);
      pushAlignmentMark(mSpannableStringBuilder, attributes);
    } else if (tag.equalsIgnoreCase("h4")) {
      startHeading(mSpannableStringBuilder, 4);
      pushAlignmentMark(mSpannableStringBuilder, attributes);
    } else if (tag.equalsIgnoreCase("h5")) {
      startHeading(mSpannableStringBuilder, 5);
      pushAlignmentMark(mSpannableStringBuilder, attributes);
    } else if (tag.equalsIgnoreCase("h6")) {
      startHeading(mSpannableStringBuilder, 6);
      pushAlignmentMark(mSpannableStringBuilder, attributes);
    } else if (tag.equalsIgnoreCase("img")) {
      // Image content means the current tag is not empty (e.g. <li><img .../></li>).
      isEmptyTag = false;
      startImg(mSpannableStringBuilder, attributes, mSpanFactory);
    } else if (tag.equalsIgnoreCase("code")) {
      start(mSpannableStringBuilder, new Code());
    } else if (tag.equalsIgnoreCase("mention")) {
      startMention(mSpannableStringBuilder, attributes);
    } else if (tag.equalsIgnoreCase("span")) {
      startSpan(mSpannableStringBuilder, attributes);
    }
  }

  private void handleEndTag(String tag) {
    if (tag.equalsIgnoreCase("br")) {
      handleBr(mSpannableStringBuilder);
    } else if (tag.equalsIgnoreCase("p")) {
      boolean empty = isEmptyTag;
      Alignment pendingAlignment = empty ? getLast(mSpannableStringBuilder, Alignment.class) : null;
      endBlockElement(mSpannableStringBuilder, mSpanFactory);
      // Plain empty paragraphs never reach setParagraphSpanFromMark (no ZWS).
      // Represent them as a blank line so they round-trip as <br>.
      if (empty && pendingAlignment == null) {
        handleBr(mSpannableStringBuilder);
      }
    } else if (tag.equalsIgnoreCase("ul")) {
      currentListAlignmentCssValue = null;
      endBlockElement(mSpannableStringBuilder, mSpanFactory);
    } else if (tag.equalsIgnoreCase("ol")) {
      currentListAlignmentCssValue = null;
      endBlockElement(mSpannableStringBuilder, mSpanFactory);
    } else if (tag.equalsIgnoreCase("li")) {
      endLi(mSpannableStringBuilder, mStyle, mSpanFactory);
    } else if (tag.equalsIgnoreCase("b")) {
      end(mSpannableStringBuilder, Bold.class, mSpanFactory.createBoldSpan(mStyle));
    } else if (tag.equalsIgnoreCase("i")) {
      end(mSpannableStringBuilder, Italic.class, mSpanFactory.createItalicSpan(mStyle));
    } else if (tag.equalsIgnoreCase("blockquote")) {
      endBlockquote(mSpannableStringBuilder, mStyle, mSpanFactory);
    } else if (tag.equalsIgnoreCase("codeblock")) {
      endCodeBlock(mSpannableStringBuilder, mStyle, mSpanFactory);
    } else if (tag.equalsIgnoreCase("a")) {
      endA(mSpannableStringBuilder, mStyle, mSpanFactory, mLinkRegex);
    } else if (tag.equalsIgnoreCase("u")) {
      end(mSpannableStringBuilder, Underline.class, mSpanFactory.createUnderlineSpan(mStyle));
    } else if (tag.equalsIgnoreCase("s")) {
      end(
          mSpannableStringBuilder,
          Strikethrough.class,
          mSpanFactory.createStrikeThroughSpan(mStyle));
    } else if (tag.equalsIgnoreCase("h1")) {
      endHeading(mSpannableStringBuilder, mStyle, mSpanFactory, 1);
    } else if (tag.equalsIgnoreCase("h2")) {
      endHeading(mSpannableStringBuilder, mStyle, mSpanFactory, 2);
    } else if (tag.equalsIgnoreCase("h3")) {
      endHeading(mSpannableStringBuilder, mStyle, mSpanFactory, 3);
    } else if (tag.equalsIgnoreCase("h4")) {
      endHeading(mSpannableStringBuilder, mStyle, mSpanFactory, 4);
    } else if (tag.equalsIgnoreCase("h5")) {
      endHeading(mSpannableStringBuilder, mStyle, mSpanFactory, 5);
    } else if (tag.equalsIgnoreCase("h6")) {
      endHeading(mSpannableStringBuilder, mStyle, mSpanFactory, 6);
    } else if (tag.equalsIgnoreCase("code")) {
      end(mSpannableStringBuilder, Code.class, mSpanFactory.createInlineCodeSpan(mStyle));
    } else if (tag.equalsIgnoreCase("mention")) {
      endMention(mSpannableStringBuilder, mStyle, mSpanFactory);
    } else if (tag.equalsIgnoreCase("span")) {
      endSpan(mSpannableStringBuilder, mStyle, mSpanFactory);
    }
  }

  private static void appendNewlines(Editable text, int minNewline) {
    final int len = text.length();
    if (len == 0) {
      return;
    }
    int existingNewlines = 0;
    for (int i = len - 1; i >= 0 && text.charAt(i) == '\n'; i--) {
      existingNewlines++;
    }
    for (int j = existingNewlines; j < minNewline; j++) {
      text.append("\n");
    }
  }

  private static void startBlockElement(Editable text) {
    appendNewlines(text, 1);
    start(text, new Newline(1));
  }

  private <T> void endBlockElement(Editable text, EnrichedSpanFactory<T> spanFactory) {
    Newline n = getLast(text, Newline.class);
    if (n != null) {
      appendNewlines(text, n.mNumNewlines);
      text.removeSpan(n);
    }
    Alignment a = getLast(text, Alignment.class);
    if (a != null) {
      setParagraphSpanFromMark(text, a, spanFactory.createAlignmentSpan(a.mCssValue));
    }
  }

  private static void handleBr(Editable text) {
    text.append('\n');
  }

  private void startLi(Editable text, Attributes attributes) {
    startBlockElement(text);

    if (currentListAlignmentCssValue != null) {
      start(text, new Alignment(currentListAlignmentCssValue));
    }

    if (isInOrderedList) {
      currentOrderedListItemIndex++;
      start(text, new List("ordered", currentOrderedListItemIndex, false));
    } else if (isInCheckboxList) {
      String isChecked = attributes.getValue("", "checked");
      start(text, new List("checked", 0, "checked".equals(isChecked)));
    } else {
      start(text, new List("unordered", 0, false));
    }
  }

  private <T> void endLi(Editable text, T style, EnrichedSpanFactory<T> spanFactory) {
    endBlockElement(text, spanFactory);

    List l = getLast(text, List.class);
    if (l != null) {
      if (l.mType.equals("ordered")) {
        setParagraphSpanFromMark(text, l, spanFactory.createOrderedListSpan(l.mIndex, style));
      } else if (l.mType.equals("checked")) {
        setParagraphSpanFromMark(text, l, spanFactory.createCheckboxListSpan(l.mChecked, style));
      } else {
        setParagraphSpanFromMark(text, l, spanFactory.createUnorderedListSpan(style));
      }
    }

    endBlockElement(text, spanFactory);
  }

  private void startBlockquote(Editable text) {
    startBlockElement(text);
    start(text, new Blockquote());
  }

  private <T> void endBlockquote(Editable text, T style, EnrichedSpanFactory<T> spanFactory) {
    endBlockElement(text, spanFactory);
    Blockquote last = getLast(text, Blockquote.class);
    setParagraphSpanFromMark(text, last, spanFactory.createBlockQuoteSpan(style));
  }

  private void startCodeBlock(Editable text) {
    startBlockElement(text);
    start(text, new CodeBlock());
  }

  private <T> void endCodeBlock(Editable text, T style, EnrichedSpanFactory<T> spanFactory) {
    endBlockElement(text, spanFactory);
    CodeBlock last = getLast(text, CodeBlock.class);
    setParagraphSpanFromMark(text, last, spanFactory.createCodeBlockSpan(style));
  }

  private void startHeading(Editable text, int level) {
    startBlockElement(text);

    switch (level) {
      case 1:
        start(text, new H1());
        break;
      case 2:
        start(text, new H2());
        break;
      case 3:
        start(text, new H3());
        break;
      case 4:
        start(text, new H4());
        break;
      case 5:
        start(text, new H5());
        break;
      case 6:
        start(text, new H6());
        break;
      default:
        throw new IllegalArgumentException("Unsupported heading level: " + level);
    }
  }

  private <T> void endHeading(
      Editable text, T style, EnrichedSpanFactory<T> spanFactory, int level) {
    endBlockElement(text, spanFactory);

    switch (level) {
      case 1:
        H1 lastH1 = getLast(text, H1.class);
        setParagraphSpanFromMark(text, lastH1, spanFactory.createH1Span(style));
        break;
      case 2:
        H2 lastH2 = getLast(text, H2.class);
        setParagraphSpanFromMark(text, lastH2, spanFactory.createH2Span(style));
        break;
      case 3:
        H3 lastH3 = getLast(text, H3.class);
        setParagraphSpanFromMark(text, lastH3, spanFactory.createH3Span(style));
        break;
      case 4:
        H4 lastH4 = getLast(text, H4.class);
        setParagraphSpanFromMark(text, lastH4, spanFactory.createH4Span(style));
        break;
      case 5:
        H5 lastH5 = getLast(text, H5.class);
        setParagraphSpanFromMark(text, lastH5, spanFactory.createH5Span(style));
        break;
      case 6:
        H6 lastH6 = getLast(text, H6.class);
        setParagraphSpanFromMark(text, lastH6, spanFactory.createH6Span(style));
        break;
      default:
        throw new IllegalArgumentException("Unsupported heading level: " + level);
    }
  }

  private static <T> T getLast(Spanned text, Class<T> kind) {
    /*
     * This knows that the last returned object from getSpans()
     * will be the most recently added.
     */
    T[] objs = text.getSpans(0, text.length(), kind);
    if (objs.length == 0) {
      return null;
    } else {
      return objs[objs.length - 1];
    }
  }

  private static void setSpanFromMark(Spannable text, Object mark, Object... spans) {
    int where = text.getSpanStart(mark);
    text.removeSpan(mark);
    int len = text.length();
    if (where != len) {
      for (Object span : spans) {
        text.setSpan(span, where, len, EnrichedSpanFlags.forSpan(span));
      }
    }
  }

  private void setParagraphSpanFromMark(Editable text, Object mark, Object... spans) {
    int where = text.getSpanStart(mark);
    text.removeSpan(mark);
    int len = text.length();

    // Block spans require at least one character to be applied.
    if (isEmptyTag) {
      text.append(EnrichedConstants.ZWS);
      len++;
    }

    // Adjust the end position to exclude the newline character, if present
    if (len > 0 && text.charAt(len - 1) == '\n') {
      len--;
    }

    if (where != len) {
      for (Object span : spans) {
        text.setSpan(span, where, len, EnrichedSpanFlags.forSpan(span));
      }
    }
  }

  private static void start(Editable text, Object mark) {
    int len = text.length();
    text.setSpan(
        mark, len, len, EnrichedSpanFlags.forSpan(mark, Spannable.SPAN_INCLUSIVE_EXCLUSIVE));
  }

  private static void end(Editable text, Class kind, Object repl) {
    Object obj = getLast(text, kind);
    if (obj != null) {
      setSpanFromMark(text, obj, repl);
    }
  }

  private static <T> void startImg(
      Editable text, Attributes attributes, EnrichedSpanFactory<T> spanFactory) {
    String src = attributes.getValue("", "src");
    String width = attributes.getValue("", "width");
    String height = attributes.getValue("", "height");

    int len = text.length();
    text.append("￼");
    Object imageSpan =
        spanFactory.createImageSpan(src, parseDimension(width), parseDimension(height));
    text.setSpan(imageSpan, len, text.length(), EnrichedSpanFlags.forSpan(imageSpan));
  }

  private static int parseDimension(String value) {
    if (value == null) return 0;
    try {
      int parsed = (int) Math.floor(Float.parseFloat(value));
      return Math.max(parsed, 0);
    } catch (NumberFormatException e) {
      return 0;
    }
  }

  private static void startA(Editable text, Attributes attributes) {
    String href = attributes.getValue("", "href");
    start(text, new Href(href));
  }

  private static boolean isWordBoundary(CharSequence text, int index) {
    if (index < 0 || index >= text.length()) return true;
    char c = text.charAt(index);
    // A zero-width space marks the start of an empty-looking paragraph.
    return Character.isWhitespace(c) || Character.isSpaceChar(c) || c == EnrichedConstants.ZWS;
  }

  // Automatic links are always whole words, so a link touching other text, an image
  // or a mention must have been added manually.
  private void demoteAutomaticLinksThatAreNotWholeWords() {
    SpannableStringBuilder text = mSpannableStringBuilder;
    EnrichedLinkSpan[] links = text.getSpans(0, text.length(), EnrichedLinkSpan.class);
    for (EnrichedLinkSpan link : links) {
      if (link.getIsManual()) continue;
      int start = text.getSpanStart(link);
      int end = text.getSpanEnd(link);
      if (isWordBoundary(text, start - 1) && isWordBoundary(text, end)) continue;

      int flags = text.getSpanFlags(link);
      text.removeSpan(link);
      EnrichedLinkSpan manualLink = mSpanFactory.createLinkSpan(link.getUrl(), mStyle, true);
      text.setSpan(manualLink, start, end, flags);
    }
  }

  private static <T> void endA(
      Editable text, T style, EnrichedSpanFactory<T> spanFactory, Pattern linkRegex) {
    Href h = getLast(text, Href.class);
    if (h != null && h.mHref != null) {
      String linkText = text.subSequence(text.getSpanStart(h), text.length()).toString();
      // HTML doesn't say whether a link was manual or automatic, so we guess.
      // A link is automatic only if:
      // - its text equals its href,
      // - the whole href matches the link regex,
      // - it's a whole word: whitespace, a line break or the paragraph edge on
      //   both sides. Its neighbours aren't parsed yet here, so this part is
      //   checked at the end of convert() by
      //   demoteAutomaticLinksThatAreNotWholeWords().
      boolean isManual =
          !linkText.equals(h.mHref)
              || (linkRegex == null || !LinkRegexUtils.fullyMatches(linkRegex, h.mHref));
      setSpanFromMark(text, h, spanFactory.createLinkSpan(h.mHref, style, isManual));
    }
  }

  private static void startMention(Editable mention, Attributes attributes) {
    String text = attributes.getValue("", "text");
    String indicator = attributes.getValue("", "indicator");

    Map<String, String> attributesMap = new HashMap<>();
    for (int i = 0; i < attributes.getLength(); i++) {
      String localName = attributes.getLocalName(i);

      if (!"text".equals(localName) && !"indicator".equals(localName)) {
        attributesMap.put(localName, attributes.getValue(i));
      }
    }

    start(mention, new Mention(indicator, text, attributesMap));
  }

  private static <T> void endMention(Editable text, T style, EnrichedSpanFactory<T> spanFactory) {
    Mention m = getLast(text, Mention.class);

    if (m == null) return;
    if (m.mText == null) return;

    setSpanFromMark(
        text, m, spanFactory.createMentionSpan(m.mText, m.mIndicator, m.mAttributes, style));
  }

  private static void startSpan(Editable text, Attributes attributes) {
    String styleAttr = attributes.getValue("", "style");
    Integer fg = null;
    Integer bg = null;
    Float fontSize = null;
    String fontFamily = null;

    if (styleAttr != null) {
      Matcher fgMatcher = CSS_FG_PATTERN.matcher(styleAttr);
      if (fgMatcher.find()) {
        fg = EnrichedColorParser.parseCssColor(fgMatcher.group(1));
      }
      Matcher bgMatcher = CSS_BG_PATTERN.matcher(styleAttr);
      if (bgMatcher.find()) {
        bg = EnrichedColorParser.parseCssColor(bgMatcher.group(1));
      }
      Matcher fontSizeMatcher = CSS_FONT_SIZE_PATTERN.matcher(styleAttr);
      if (fontSizeMatcher.find()) {
        String fontSizeString = fontSizeMatcher.group(1);
        if (fontSizeString != null) {
          fontSize = Float.parseFloat(fontSizeString);
        }
      }
      Matcher fontFamilyMatcher = CSS_FONT_FAMILY_PATTERN.matcher(styleAttr);
      if (fontFamilyMatcher.find()) {
        fontFamily = parseCssFontFamily(fontFamilyMatcher.group(1));
      }
    }

    if (!new CustomStyle(fg, bg, fontSize, fontFamily).isEmpty()) {
      start(text, new CustomStyleMark(fg, bg, fontSize, fontFamily));
    }
  }

  private static String parseCssFontFamily(String raw) {
    if (raw == null) return null;
    String value = firstInFontFamilyString(raw).trim();
    if (value.length() >= 2
        && ((value.startsWith("'") && value.endsWith("'"))
            || (value.startsWith("\"") && value.endsWith("\"")))) {
      value = value.substring(1, value.length() - 1);
    }
    return value.isEmpty() ? null : value;
  }

  private static String firstInFontFamilyString(String value) {
    char quote = 0;
    for (int i = 0; i < value.length(); i++) {
      char c = value.charAt(i);
      if (quote != 0) {
        if (c == quote) quote = 0;
      } else if (c == '\'' || c == '"') {
        quote = c;
      } else if (c == ',') {
        return value.substring(0, i);
      }
    }
    return value;
  }

  private static <T> void endSpan(Editable text, T style, EnrichedSpanFactory<T> spanFactory) {
    CustomStyleMark mark = getLast(text, CustomStyleMark.class);
    if (mark == null) return;
    setSpanFromMark(
        text,
        mark,
        spanFactory.createCustomStyleSpan(mark.mFg, mark.mBg, mark.mFontSize, mark.mFontFamily));
  }

  public void setDocumentLocator(Locator locator) {}

  public void startDocument() {}

  public void endDocument() {}

  public void startPrefixMapping(String prefix, String uri) {}

  public void endPrefixMapping(String prefix) {}

  public void startElement(String uri, String localName, String qName, Attributes attributes) {
    // Whitespace right before a nested line tag is layout, before an inline tag it is content.
    if (isLineTag(localName)) {
      mPendingWhitespace.setLength(0);
    } else {
      flushPendingWhitespace();
    }
    mAfterLineTagEnd = false;
    if (isTextTag(localName)) mTextTagDepth++;
    handleStartTag(localName, attributes);
  }

  public void endElement(String uri, String localName, String qName) {
    // Whitespace right before a closing tag is content of that element.
    flushPendingWhitespace();
    mAfterLineTagEnd = isLineTag(localName);
    if (isTextTag(localName) && mTextTagDepth > 0) mTextTagDepth--;
    handleEndTag(localName);
  }

  public void characters(char[] ch, int start, int length) {
    // Text keeps its spaces as written.
    if (mTextTagDepth > 0) {
      if (isWhitespaceOnly(ch, start, length)) {
        // Whitespace right after a nested line tag is layout.
        if (!mAfterLineTagEnd) mPendingWhitespace.append(ch, start, length);
        return;
      }
      flushPendingWhitespace();
      mAfterLineTagEnd = false;
      appendPreservedCharacters(new String(ch, start, length));
      return;
    }

    StringBuilder sb = new StringBuilder();

    /*
     * Ignore whitespace that immediately follows other whitespace;
     * newlines count as spaces.
     */
    for (int i = 0; i < length; i++) {
      char c = ch[i + start];
      if (c == ' ' || c == '\n') {
        char pred;
        int len = sb.length();
        if (len == 0) {
          len = mSpannableStringBuilder.length();
          if (len == 0) {
            pred = '\n';
          } else {
            pred = mSpannableStringBuilder.charAt(len - 1);
          }
        } else {
          pred = sb.charAt(len - 1);
        }
        if (pred != ' ' && pred != '\n') {
          sb.append(' ');
        }
      } else {
        sb.append(c);
      }
    }
    // Only mark the tag as non-empty if content was actually appended after
    // whitespace collapsing. A space-only list item (e.g. <li> </li>) would
    // have its space dropped when the preceding char is a newline, leaving
    // nothing to anchor a span — the ZWS placeholder must still be inserted.
    if (sb.length() > 0) isEmptyTag = false;
    mSpannableStringBuilder.append(sb);
  }

  // Keeps leading, trailing and consecutive spaces. A newline inside text is not a line break in
  // HTML, so it becomes a space.
  private void appendPreservedCharacters(CharSequence text) {
    StringBuilder sb = new StringBuilder(text.length());
    for (int i = 0; i < text.length(); i++) {
      char c = text.charAt(i);
      sb.append(c == '\n' ? ' ' : c);
    }
    if (sb.length() > 0) isEmptyTag = false;
    mSpannableStringBuilder.append(sb);
  }

  private void flushPendingWhitespace() {
    if (mPendingWhitespace.length() == 0) return;
    appendPreservedCharacters(mPendingWhitespace);
    mPendingWhitespace.setLength(0);
  }

  public void ignorableWhitespace(char[] ch, int start, int length) {}

  public void processingInstruction(String target, String data) {}

  public void skippedEntity(String name) {}

  private static class H1 {}

  private static class H2 {}

  private static class H3 {}

  private static class H4 {}

  private static class H5 {}

  private static class H6 {}

  private static class Bold {}

  private static class Italic {}

  private static class Underline {}

  private static class Code {}

  private static class CodeBlock {}

  private static class Strikethrough {}

  private static class Blockquote {}

  private static class List {
    public int mIndex;
    public String mType;
    public boolean mChecked;

    public List(String type, int index, boolean checked) {
      mType = type;
      mIndex = index;
      mChecked = checked;
    }
  }

  private static class Mention {
    public Map<String, String> mAttributes;
    public String mIndicator;
    public String mText;

    public Mention(String indicator, String text, Map<String, String> attributes) {
      mIndicator = indicator;
      mAttributes = attributes;
      mText = text;
    }
  }

  private static class Href {
    public String mHref;

    public Href(String href) {
      mHref = href;
    }
  }

  private static class Newline {
    private final int mNumNewlines;

    public Newline(int numNewlines) {
      mNumNewlines = numNewlines;
    }
  }

  private static class CustomStyleMark {
    public final Integer mFg;
    public final Integer mBg;
    public final Float mFontSize;
    public final String mFontFamily;

    public CustomStyleMark(Integer fg, Integer bg, Float fontSize, String fontFamily) {
      mFg = fg;
      mBg = bg;
      mFontSize = fontSize;
      mFontFamily = fontFamily;
    }
  }

  private static class Alignment {
    final String mCssValue;

    public Alignment(String cssValue) {
      this.mCssValue = cssValue;
    }
  }
}
