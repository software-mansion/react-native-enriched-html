/**
 * GumboNormalizer.c
 *
 * Gumbo-based HTML normalizer (C implementation).
 * Converts arbitrary external HTML into the canonical subset that our enriched
 * parser understands.
 */

#define GUMBO_IMPLEMENTATION

#ifdef __clang__
#pragma clang diagnostic push
#pragma clang diagnostic ignored "-Weverything"
#elif defined(__GNUC__)
#pragma GCC diagnostic push
#pragma GCC diagnostic ignored "-Wall"
#pragma GCC diagnostic ignored "-Wextra"
#endif

#include "GumboParser.h"

#ifdef __clang__
#pragma clang diagnostic pop
#elif defined(__GNUC__)
#pragma GCC diagnostic pop
#endif

#include <ctype.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>

/* ------------------------------------------------------------------ */
/*  Dynamic string buffer                                              */
/* ------------------------------------------------------------------ */

typedef struct {
  char *data;
  size_t len;
  size_t cap;
} buffer_t;

static buffer_t buffer_create(size_t initial_cap) {
  buffer_t b;
  b.cap = initial_cap > 64 ? initial_cap : 64;
  b.data = (char *)malloc(b.cap);
  b.len = 0;
  if (b.data)
    b.data[0] = '\0';
  return b;
}

static void buffer_ensure(buffer_t *b, size_t extra) {
  if (b->len + extra + 1 > b->cap) {
    while (b->len + extra + 1 > b->cap)
      b->cap *= 2;
    b->data = (char *)realloc(b->data, b->cap);
  }
}

static void buffer_append(buffer_t *b, const char *s, size_t n) {
  if (!s || n == 0)
    return;
  buffer_ensure(b, n);
  memcpy(b->data + b->len, s, n);
  b->len += n;
  b->data[b->len] = '\0';
}

static void buffer_append_str(buffer_t *b, const char *s) {
  if (!s)
    return;
  buffer_append(b, s, strlen(s));
}

static void buffer_clear(buffer_t *b) {
  b->len = 0;
  b->data[0] = '\0';
}

static char *buffer_finish(buffer_t *b) { return b->data; /* caller owns */ }

/* ------------------------------------------------------------------ */
/*  Tag classification helpers                                         */
/* ------------------------------------------------------------------ */

typedef enum {
  TAG_CLASS_SKIP,         /* tag stripped, children processed    */
  TAG_CLASS_INLINE,       /* canonical inline tag                */
  TAG_CLASS_BLOCK,        /* canonical block tag                 */
  TAG_CLASS_SELF_CLOSING, /* e.g. <br>, <img>                   */
  TAG_CLASS_PASS,         /* pass-through (e.g. <html>, <body>) */
} tag_class_t;

static const char *canonical_name(const char *name) {
  if (strcmp(name, "strong") == 0)
    return "b";
  if (strcmp(name, "em") == 0)
    return "i";
  if (strcmp(name, "del") == 0 || strcmp(name, "strike") == 0)
    return "s";
  if (strcmp(name, "ins") == 0)
    return "u";
  if (strcmp(name, "pre") == 0)
    return "codeblock";
  return NULL;
}

static tag_class_t classify_tag(const char *name) {
  if (strcmp(name, "b") == 0 || strcmp(name, "i") == 0 ||
      strcmp(name, "u") == 0 || strcmp(name, "s") == 0 ||
      strcmp(name, "code") == 0 || strcmp(name, "a") == 0 ||
      strcmp(name, "strong") == 0 || strcmp(name, "em") == 0 ||
      strcmp(name, "del") == 0 || strcmp(name, "strike") == 0 ||
      strcmp(name, "ins") == 0 || strcmp(name, "mention") == 0)
    return TAG_CLASS_INLINE;

  if (strcmp(name, "p") == 0 || strcmp(name, "h1") == 0 ||
      strcmp(name, "h2") == 0 || strcmp(name, "h3") == 0 ||
      strcmp(name, "h4") == 0 || strcmp(name, "h5") == 0 ||
      strcmp(name, "h6") == 0 || strcmp(name, "ul") == 0 ||
      strcmp(name, "ol") == 0 || strcmp(name, "li") == 0 ||
      strcmp(name, "blockquote") == 0 || strcmp(name, "codeblock") == 0 ||
      strcmp(name, "pre") == 0)
    return TAG_CLASS_BLOCK;

  if (strcmp(name, "br") == 0 || strcmp(name, "img") == 0)
    return TAG_CLASS_SELF_CLOSING;

  if (strcmp(name, "html") == 0 || strcmp(name, "head") == 0 ||
      strcmp(name, "body") == 0)
    return TAG_CLASS_PASS;

  return TAG_CLASS_SKIP;
}

/* ------------------------------------------------------------------ */
/*  DOM helpers — get tag name, node type checks                       */
/* ------------------------------------------------------------------ */

static bool is_element(GumboNode *node) {
  return node && (node->type == GUMBO_NODE_ELEMENT ||
                  node->type == GUMBO_NODE_TEMPLATE);
}

static bool is_text(GumboNode *node) {
  return node &&
         (node->type == GUMBO_NODE_TEXT || node->type == GUMBO_NODE_WHITESPACE);
}

/** Get the lowercased tag name of an element node into buf. */
static const char *get_tag_name(GumboNode *node, char *buf, size_t buf_sz) {
  if (!is_element(node))
    return NULL;
  GumboElement *el = &node->v.element;

  if (el->tag != GUMBO_TAG_UNKNOWN) {
    const char *name = gumbo_normalized_tagname(el->tag);
    if (name && name[0]) {
      size_t n = strlen(name);
      if (n >= buf_sz)
        n = buf_sz - 1;
      memcpy(buf, name, n);
      buf[n] = '\0';
      return buf;
    }
  }

  /* Unknown tag — extract from original_tag */
  GumboStringPiece piece = el->original_tag;
  gumbo_tag_from_original_text(&piece);
  if (piece.data && piece.length > 0) {
    size_t n = piece.length < buf_sz - 1 ? piece.length : buf_sz - 1;
    for (size_t i = 0; i < n; i++)
      buf[i] = (char)tolower((unsigned char)piece.data[i]);
    buf[n] = '\0';
    return buf;
  }
  return NULL;
}

static bool is_list_node(GumboNode *node) {
  char buf[64];
  const char *n = get_tag_name(node, buf, sizeof(buf));
  return n && (strcmp(n, "ul") == 0 || strcmp(n, "ol") == 0);
}

static bool is_blockquote_node(GumboNode *node) {
  char buf[64];
  const char *n = get_tag_name(node, buf, sizeof(buf));
  return n && strcmp(n, "blockquote") == 0;
}

static bool is_br_node(GumboNode *node) {
  char buf[64];
  const char *n = get_tag_name(node, buf, sizeof(buf));
  return n && strcmp(n, "br") == 0;
}

static bool is_code_block_node(GumboNode *node) {
  char buf[64];
  const char *n = get_tag_name(node, buf, sizeof(buf));
  return n && (strcmp(n, "pre") == 0 || strcmp(n, "codeblock") == 0);
}

static bool is_block_producing(GumboNode *node) {
  char buf[64];
  const char *n = get_tag_name(node, buf, sizeof(buf));
  if (!n)
    return false;
  if (classify_tag(n) == TAG_CLASS_BLOCK)
    return true;
  return strcmp(n, "div") == 0 || strcmp(n, "table") == 0 ||
         strcmp(n, "tr") == 0;
}

/** True if all children are inline/text (no block-producing elements). */
static bool is_purely_inline(GumboNode *node) {
  if (!is_element(node))
    return true;
  GumboVector *children = &node->v.element.children;
  for (unsigned int i = 0; i < children->length; i++) {
    if (is_block_producing(children->data[i]))
      return false;
  }
  return true;
}

static bool is_table_tag(const char *name) {
  return strcmp(name, "table") == 0 || strcmp(name, "thead") == 0 ||
         strcmp(name, "tbody") == 0 || strcmp(name, "tfoot") == 0 ||
         strcmp(name, "tr") == 0 || strcmp(name, "td") == 0 ||
         strcmp(name, "th") == 0 || strcmp(name, "caption") == 0 ||
         strcmp(name, "colgroup") == 0 || strcmp(name, "col") == 0;
}

/** Table tags that hold inline text rather than other table tags. */
static bool is_table_text_tag(const char *name) {
  return strcmp(name, "td") == 0 || strcmp(name, "th") == 0 ||
         strcmp(name, "caption") == 0;
}

/** True if any direct child is block-producing or a blockquote. */
static bool has_block_or_bq_child(GumboNode *node) {
  if (!is_element(node))
    return false;
  GumboVector *children = &node->v.element.children;
  for (unsigned int i = 0; i < children->length; i++) {
    GumboNode *c = children->data[i];
    if (is_block_producing(c) || is_blockquote_node(c))
      return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/*  CSS style → canonical tag mapping  (simple string matching)        */
/* ------------------------------------------------------------------ */

typedef struct {
  const char *val;
  size_t len;
} css_slice_t;

typedef struct {
  css_slice_t fg;
  css_slice_t bg;
  css_slice_t font_size;
  css_slice_t font_family;
} custom_style_t;

typedef struct {
  bool bold;
  bool italic;
  bool underline;
  bool strikethrough;
  custom_style_t custom;
} css_styles_t;

static const char *find_css_value(const char *style, size_t style_len,
                                  const char *prop_name, size_t *val_len) {
  size_t plen = strlen(prop_name);
  const char *end = style + style_len;
  const char *p = style;
  while (p < end) {
    while (p < end &&
           (*p == ' ' || *p == '\t' || *p == ';' || *p == '\n' || *p == '\r'))
      p++;
    if (p >= end)
      break;
    if ((size_t)(end - p) > plen && strncmp(p, prop_name, plen) == 0) {
      const char *after = p + plen;
      while (after < end && (*after == ' ' || *after == '\t'))
        after++;
      if (after < end && *after == ':') {
        after++;
        while (after < end && (*after == ' ' || *after == '\t'))
          after++;
        const char *val_start = after;
        while (after < end && *after != ';')
          after++;
        const char *val_end = after;
        while (val_end > val_start &&
               (*(val_end - 1) == ' ' || *(val_end - 1) == '\t'))
          val_end--;
        *val_len = (size_t)(val_end - val_start);
        return val_start;
      }
    }
    while (p < end && *p != ';')
      p++;
    if (p < end)
      p++;
  }
  return NULL;
}

/* Escapes the characters that would otherwise let a value break out of a
 * double-quoted HTML attribute. Gumbo's GumboAttribute.value is already
 * character-reference-decoded, so every attribute value written to `out`
 * must go through this before being re-parsed downstream - otherwise it's
 * decoded a second time there. */
static void append_escaped_attr_value(buffer_t *out, const char *val,
                                      size_t val_len) {
  for (size_t i = 0; i < val_len; i++) {
    if (val[i] == '&')
      buffer_append_str(out, "&amp;");
    else if (val[i] == '"')
      buffer_append_str(out, "&quot;");
    else if (val[i] == '<')
      buffer_append_str(out, "&lt;");
    else if (val[i] == '>')
      buffer_append_str(out, "&gt;");
    else
      buffer_append(out, &val[i], 1);
  }
}

static void append_style_prop(buffer_t *out, const char *prefix,
                              const char *val, size_t val_len, bool *first) {
  if (!*first)
    buffer_append_str(out, "; ");
  *first = false;
  buffer_append_str(out, prefix);
  append_escaped_attr_value(out, val, val_len);
}

static bool css_val_contains(const char *val, size_t val_len,
                             const char *needle) {
  size_t nlen = strlen(needle);
  if (nlen > val_len)
    return false;
  for (size_t i = 0; i <= val_len - nlen; i++) {
    bool match = true;
    for (size_t j = 0; j < nlen; j++) {
      if (tolower((unsigned char)val[i + j]) !=
          tolower((unsigned char)needle[j])) {
        match = false;
        break;
      }
    }
    if (match)
      return true;
  }
  return false;
}

static bool css_value_is(css_slice_t value, const char *keyword) {
  return value.len == strlen(keyword) &&
         strncasecmp(value.val, keyword, value.len) == 0;
}

static css_slice_t find_custom_css_value(const char *style, size_t style_len,
                                         const char *prop_name) {
  css_slice_t slice = {NULL, 0};
  slice.val = find_css_value(style, style_len, prop_name, &slice.len);
  // `inherit` must not overwrite the parent span's value
  if (!slice.val || css_value_is(slice, "inherit"))
    return (css_slice_t){NULL, 0};
  return slice;
}

static css_styles_t parse_css_style(const char *style_value, size_t style_len) {
  css_styles_t result = {
      false, false, false, false, {{NULL, 0}, {NULL, 0}, {NULL, 0}, {NULL, 0}}};
  if (!style_value || style_len == 0)
    return result;

  size_t vlen;
  const char *val;

  val = find_css_value(style_value, style_len, "font-weight", &vlen);
  if (val) {
    if (css_val_contains(val, vlen, "bold") ||
        css_val_contains(val, vlen, "bolder")) {
      result.bold = true;
    } else {
      int num = atoi(val);
      if (num >= 700)
        result.bold = true;
    }
  }

  val = find_css_value(style_value, style_len, "font-style", &vlen);
  if (val) {
    if (css_val_contains(val, vlen, "italic") ||
        css_val_contains(val, vlen, "oblique"))
      result.italic = true;
  }

  {
    const char *search_start = style_value;
    size_t search_remaining = style_len;
    while (search_remaining > 0) {
      val = find_css_value(search_start, search_remaining,
                           "text-decoration-line", &vlen);
      if (!val)
        val = find_css_value(search_start, search_remaining, "text-decoration",
                             &vlen);
      if (!val)
        break;
      if (css_val_contains(val, vlen, "underline"))
        result.underline = true;
      if (css_val_contains(val, vlen, "line-through"))
        result.strikethrough = true;
      size_t consumed = (size_t)(val + vlen - search_start);
      if (consumed >= search_remaining)
        break;
      search_start = val + vlen;
      search_remaining = style_len - (size_t)(search_start - style_value);
    }
  }

  result.custom.fg = find_custom_css_value(style_value, style_len, "color");
  result.custom.bg =
      find_custom_css_value(style_value, style_len, "background-color");
  // `transparent` must not overwrite the parent span's background-color value
  if (css_value_is(result.custom.bg, "transparent"))
    result.custom.bg = (css_slice_t){NULL, 0};
  result.custom.font_size =
      find_custom_css_value(style_value, style_len, "font-size");
  result.custom.font_family =
      find_custom_css_value(style_value, style_len, "font-family");

  return result;
}

static css_styles_t extra_styles(css_styles_t s, const char *tag) {
  if (strcmp(tag, "b") == 0)
    s.bold = false;
  if (strcmp(tag, "i") == 0)
    s.italic = false;
  if (strcmp(tag, "u") == 0)
    s.underline = false;
  if (strcmp(tag, "s") == 0)
    s.strikethrough = false;
  return s;
}

static void emit_styles_open(buffer_t *out, css_styles_t s) {
  if (s.bold)
    buffer_append_str(out, "<b>");
  if (s.italic)
    buffer_append_str(out, "<i>");
  if (s.underline)
    buffer_append_str(out, "<u>");
  if (s.strikethrough)
    buffer_append_str(out, "<s>");
}

static void emit_styles_close(buffer_t *out, css_styles_t s) {
  if (s.strikethrough)
    buffer_append_str(out, "</s>");
  if (s.underline)
    buffer_append_str(out, "</u>");
  if (s.italic)
    buffer_append_str(out, "</i>");
  if (s.bold)
    buffer_append_str(out, "</b>");
}

static bool custom_style_is_empty(custom_style_t s) {
  return !s.fg.len && !s.bg.len && !s.font_size.len && !s.font_family.len;
}

static void emit_custom_style_open(buffer_t *out, custom_style_t s) {
  bool first = true;
  buffer_append_str(out, "<span style=\"");
  if (s.fg.len)
    append_style_prop(out, "color: ", s.fg.val, s.fg.len, &first);
  if (s.bg.len)
    append_style_prop(out, "background-color: ", s.bg.val, s.bg.len, &first);
  if (s.font_size.len)
    append_style_prop(out, "font-size: ", s.font_size.val, s.font_size.len,
                      &first);
  if (s.font_family.len)
    append_style_prop(out, "font-family: ", s.font_family.val,
                      s.font_family.len, &first);
  buffer_append_str(out, "\">");
}

/* ------------------------------------------------------------------ */
/*  Attribute emission helpers                                         */
/* ------------------------------------------------------------------ */

static const char *get_attr(GumboElement *el, const char *name) {
  GumboAttribute *attr = gumbo_get_attribute(&el->attributes, name);
  if (attr)
    return attr->value;
  return NULL;
}

static void emit_one_attr(buffer_t *out, GumboElement *el,
                          const char *attr_name) {
  const char *val = get_attr(el, attr_name);
  if (val && val[0]) {
    buffer_append_str(out, " ");
    buffer_append_str(out, attr_name);
    buffer_append_str(out, "=\"");
    append_escaped_attr_value(out, val, strlen(val));
    buffer_append_str(out, "\"");
  }
}

/* Tags that may carry a text-align style in our canonical output */
static bool is_alignable_tag(const char *tag_name) {
  return strcmp(tag_name, "p") == 0 || strcmp(tag_name, "ul") == 0 ||
         strcmp(tag_name, "ol") == 0 || strcmp(tag_name, "h1") == 0 ||
         strcmp(tag_name, "h2") == 0 || strcmp(tag_name, "h3") == 0 ||
         strcmp(tag_name, "h4") == 0 || strcmp(tag_name, "h5") == 0 ||
         strcmp(tag_name, "h6") == 0;
}

static const char *canonical_alignment(const char *val, size_t val_len) {
  static const char *aligns[] = {"left", "center", "right", "justify"};
  for (size_t i = 0; i < 4; i++) {
    size_t alen = strlen(aligns[i]);
    if (alen != val_len)
      continue;
    bool match = true;
    for (size_t j = 0; j < val_len; j++) {
      if (tolower((unsigned char)val[j]) != aligns[i][j]) {
        match = false;
        break;
      }
    }
    if (match)
      return aligns[i];
  }
  return NULL;
}

static void emit_alignment(GumboElement *el, const char *tag_name,
                           buffer_t *out) {
  if (!is_alignable_tag(tag_name))
    return;
  const char *style = get_attr(el, "style");
  if (!style)
    return;
  size_t vlen;
  const char *val = find_css_value(style, strlen(style), "text-align", &vlen);
  if (!val)
    return;
  const char *canon = canonical_alignment(val, vlen);
  if (!canon)
    return;
  buffer_append_str(out, " style=\"text-align: ");
  buffer_append_str(out, canon);
  buffer_append_str(out, "\"");
}

static bool is_checkbox_list(GumboElement *el) {
  const char *val = get_attr(el, "data-type");
  if (val && (strcmp(val, "checkbox") == 0 || strcmp(val, "checkboxList") == 0)) {
    return true;
  }

  // In Google Docs and MS Word the <li> elements define if it is a checkbox
  // list. We only need to check the first <li>.
  GumboVector *children = &el->children;
  for (unsigned int i = 0; i < children->length; i++) {
    GumboNode *child = children->data[i];
    if (is_element(child)) {
      char child_tag[64];
      if (get_tag_name(child, child_tag, sizeof(child_tag)) && strcmp(child_tag, "li") == 0) {
        GumboElement *child_el = &child->v.element;
        const char *role = get_attr(child_el, "role");
        const char *cls = get_attr(child_el, "class");

        // Matches Google Docs (role="checkbox") OR MS Word (class includes "checklist")
        return (role && strcmp(role, "checkbox") == 0) ||
               (cls && strstr(cls, "checklist") != NULL);
      }
    }
  }

  return false;
}

static void emit_attributes(GumboElement *el, const char *tag_name,
                            buffer_t *out) {
  if (strcmp(tag_name, "a") == 0) {
    emit_one_attr(out, el, "href");
  } else if (strcmp(tag_name, "img") == 0) {
    const char *src_val = get_attr(el, "src");
    if (src_val && src_val[0]) {
      emit_one_attr(out, el, "src");
    } else {
      buffer_append_str(out, " src=\"\"");
    }
    emit_one_attr(out, el, "alt");
    emit_one_attr(out, el, "width");
    emit_one_attr(out, el, "height");
  } else if (strcmp(tag_name, "ul") == 0) {
    if (is_checkbox_list(el)) {
      buffer_append_str(out, " data-type=\"checkbox\"");
    }
    emit_alignment(el, tag_name, out);
  } else if (strcmp(tag_name, "li") == 0) {
    const char *data_checked = get_attr(el, "data-checked");
    const char *aria_checked = get_attr(el, "aria-checked");
    const char *level_text = get_attr(el, "data-leveltext");

    // "\xEF\x83\xBE" is the UTF-8 hex encoding for U+F0FE (MS Word Checked Box)
    if (gumbo_get_attribute(&el->attributes, "checked") != NULL ||
        (data_checked && strcmp(data_checked, "true") == 0) ||
        (aria_checked && strcmp(aria_checked, "true") == 0) ||
        (level_text && strcmp(level_text, "\xEF\x83\xBE") == 0)) {
      buffer_append_str(out, " checked");
    }
  } else if (strcmp(tag_name, "mention") == 0) {
    for (unsigned int i = 0; i < el->attributes.length; i++) {
      GumboAttribute *attr = (GumboAttribute *)el->attributes.data[i];
      emit_one_attr(out, el, attr->name);
    }
  } else {
    /* preserve text-align */
    emit_alignment(el, tag_name, out);
  }
}

/* ------------------------------------------------------------------ */
/*  Google Docs specific handling                                       */
/* ------------------------------------------------------------------ */

static bool is_google_docs_wrapper(GumboElement *el, const char *tag_name) {
  if (strcmp(tag_name, "b") != 0)
    return false;
  const char *id_val = get_attr(el, "id");
  if (!id_val)
    return false;
  size_t id_len = strlen(id_val);
  return (id_len > 20 && strncmp(id_val, "docs-internal-guid-", 19) == 0);
}

/* ------------------------------------------------------------------ */
/*  Nested custom style spans                                          */
/* ------------------------------------------------------------------ */

static bool is_styled_span(GumboNode *node) {
  char buf[64];
  const char *n = get_tag_name(node, buf, sizeof(buf));
  if (!n || strcmp(n, "span") != 0)
    return false;
  const char *sval = get_attr(&node->v.element, "style");
  return !custom_style_is_empty(
      parse_css_style(sval, sval ? strlen(sval) : 0).custom);
}

static bool has_styled_span_descendant(GumboNode *node) {
  if (!is_element(node))
    return false;
  GumboVector *children = &node->v.element.children;
  for (unsigned int i = 0; i < children->length; i++) {
    GumboNode *c = children->data[i];
    if (is_styled_span(c) || has_styled_span_descendant(c))
      return true;
  }
  return false;
}

/* ------------------------------------------------------------------ */
/*  Recursive DOM tree walker                                          */
/* ------------------------------------------------------------------ */

static void walk_node(GumboNode *node, buffer_t *out,
                      const custom_style_t *inherited);

/** Receives one line of a code block, with its open inline tags closed.
 *  has_content is false for an empty line. */
typedef void (*code_line_fn)(buffer_t *line, bool has_content, void *ctx);

static void walk_children(GumboNode *node, buffer_t *out,
                          const custom_style_t *inherited);
static bool has_code_line_break(const char *html, size_t len);
static void split_code_lines(const char *html, size_t len,
                             code_line_fn emit_line, void *ctx);
static void emit_code_lines(const char *html, size_t len, buffer_t *out,
                            GumboElement *align_el);

/* ------------------------------------------------------------------ */
/*  Blockquote content flattening                                      */
/* ------------------------------------------------------------------ */

static void flatten_bq_node(GumboNode *node, buffer_t *ib, buffer_t *out,
                            const custom_style_t *inherited);

/** True if buf is empty or contains only ASCII whitespace. */
static bool is_whitespace_only(const char *data, size_t len) {
  for (size_t i = 0; i < len; i++) {
    unsigned char c = (unsigned char)data[i];
    if (c != ' ' && c != '\t' && c != '\n' && c != '\r' && c != '\f')
      return false;
  }
  return true;
}

/** Whitespace-only text next to blocks or between table parts is just layout.
 *  E.g. `<p>123</p>\n<p>456</p>`. */
static bool is_layout_whitespace(GumboNode *node) {
  if (node->type != GUMBO_NODE_WHITESPACE)
    return false;
  char buf[64];
  const char *parent_name = get_tag_name(node->parent, buf, sizeof(buf));
  return parent_name &&
         (has_block_or_bq_child(node->parent) ||
          (is_table_tag(parent_name) && !is_table_text_tag(parent_name)));
}

/**
 * Flush buffered inline content as a <p>. Inter-block whitespace (newlines /
 * spaces between block tags in pretty-printed HTML) is discarded so it does
 * not become empty paragraphs that later serialize as extra <br>s.
 */
static bool flush_inline_p(buffer_t *ib, buffer_t *out,
                           GumboElement *align_el) {
  bool emitted = ib->len > 0 && !is_whitespace_only(ib->data, ib->len);
  if (emitted) {
    buffer_append_str(out, "<p");
    if (align_el)
      emit_alignment(align_el, "p", out);
    buffer_append_str(out, ">");
    buffer_append(out, ib->data, ib->len);
    buffer_append_str(out, "</p>");
  }
  buffer_clear(ib);
  return emitted;
}

static void flatten_bq_children(GumboNode *node, buffer_t *ib, buffer_t *out,
                                const custom_style_t *inherited) {
  if (!is_element(node))
    return;
  GumboVector *children = &node->v.element.children;
  for (unsigned int i = 0; i < children->length; i++) {
    flatten_bq_node(children->data[i], ib, out, inherited);
  }
}

static void flatten_bq_node(GumboNode *node, buffer_t *ib, buffer_t *out,
                            const custom_style_t *inherited) {
  if (!node)
    return;
  if (is_text(node)) {
    walk_node(node, ib, inherited);
    return;
  }
  if (!is_element(node)) {
    return;
  }
  if (is_br_node(node)) {
    // Emit the canonical <br> so it is not silently dropped.
    // With buffered inline content it just terminates the current paragraph.
    if (!flush_inline_p(ib, out, NULL)) {
      buffer_append_str(out, "<br>");
    }
    return;
  }
  // A code block can't be nested in a blockquote, so its lines become separate
  // paragraphs. Its inline content is collected whole first (as for a
  // top-level code block), so both newlines and <br>s split it.
  if (is_code_block_node(node) && is_purely_inline(node)) {
    flush_inline_p(ib, out, NULL);
    walk_children(node, ib, inherited);
    if (has_code_line_break(ib->data, ib->len)) {
      emit_code_lines(ib->data, ib->len, out, &node->v.element);
      buffer_clear(ib);
    } else {
      flush_inline_p(ib, out, &node->v.element);
    }
    return;
  }
  if (is_block_producing(node) || is_blockquote_node(node)) {
    flush_inline_p(ib, out, NULL);
    flatten_bq_children(node, ib, out, inherited);
    // A code block can't be nested in a blockquote, so its lines become
    // separate paragraphs.
    if (is_code_block_node(node) && has_code_line_break(ib->data, ib->len)) {
      emit_code_lines(ib->data, ib->len, out, &node->v.element);
      buffer_clear(ib);
      return;
    }
    // The flattened block becomes a <p>; carry over its text-align (if any).
    flush_inline_p(ib, out, &node->v.element);
    return;
  }
  walk_node(node, ib, inherited);
}

/* ------------------------------------------------------------------ */
/*  List item content flattening                                       */
/* ------------------------------------------------------------------ */

typedef struct {
  GumboElement *el;
  css_styles_t styles;
  GumboNode **nested_lists;
  int *nested_count;
  int max_nested;
  bool has_emitted;
  const custom_style_t *inherited;
} li_ctx_t;

static void flatten_li_node(GumboNode *node, buffer_t *ib, buffer_t *out,
                            li_ctx_t *ctx);

static void flush_li_buffer(buffer_t *ib, buffer_t *out, li_ctx_t *ctx) {
  /* Whitespace around blocks inside an <li> (e.g. `<li>\n<p>a</p>\n</li>`)
   * is layout noise, not an extra list item. */
  if (is_whitespace_only(ib->data, ib->len)) {
    buffer_clear(ib);
    return;
  }
  buffer_append_str(out, "<li");
  emit_attributes(ctx->el, "li", out);
  buffer_append_str(out, ">");
  emit_styles_open(out, ctx->styles);
  buffer_append(out, ib->data, ib->len);
  emit_styles_close(out, ctx->styles);
  buffer_append_str(out, "</li>");
  buffer_clear(ib);
  ctx->has_emitted = true;
}

typedef struct {
  buffer_t *out;
  li_ctx_t *li;
} li_code_line_ctx_t;

/** Emits a code line as its own <li>. Empty lines are dropped, as with <br>. */
static void emit_li_code_line(buffer_t *line, bool has_content, void *ctx) {
  if (!has_content)
    return;
  li_code_line_ctx_t *c = (li_code_line_ctx_t *)ctx;
  flush_li_buffer(line, c->out, c->li);
}

static void flatten_li_children(GumboNode *node, buffer_t *ib, buffer_t *out,
                                li_ctx_t *ctx) {
  if (!is_element(node))
    return;
  GumboVector *children = &node->v.element.children;
  for (unsigned int i = 0; i < children->length; i++) {
    flatten_li_node(children->data[i], ib, out, ctx);
  }
}

static void flatten_li_node(GumboNode *node, buffer_t *ib, buffer_t *out,
                            li_ctx_t *ctx) {
  if (!node)
    return;
  if (is_text(node)) {
    walk_node(node, ib, ctx->inherited);
    return;
  }
  if (!is_element(node)) {
    flatten_li_children(node, ib, out, ctx);
    return;
  }

  char buf[64];
  const char *tag = get_tag_name(node, buf, sizeof(buf));
  if (tag && strcmp(tag, "img") == 0) {
    const char *role = get_attr(ctx->el, "role");
    // strip the <img> that Google Docs uses for the display of a checkbox icon
    if (role && strcmp(role, "checkbox") == 0) {
      return;
    }
  }

  if (is_list_node(node)) {
    if (*ctx->nested_count < ctx->max_nested) {
      ctx->nested_lists[*ctx->nested_count] = node;
      (*ctx->nested_count)++;
    }
    return;
  }
  if (is_br_node(node)) {
    flush_li_buffer(ib, out, ctx);
    return;
  }
  // A code block can't be nested in a list item, so its lines become separate
  // items, like lines split by <br>. Its inline content is collected whole
  // first (as for a top-level code block), so both newlines and <br>s split
  // it.
  if (is_code_block_node(node) && is_purely_inline(node)) {
    flush_li_buffer(ib, out, ctx);
    walk_children(node, ib, ctx->inherited);
    if (has_code_line_break(ib->data, ib->len)) {
      li_code_line_ctx_t line_ctx = {out, ctx};
      split_code_lines(ib->data, ib->len, emit_li_code_line, &line_ctx);
      buffer_clear(ib);
    } else {
      flush_li_buffer(ib, out, ctx);
    }
    return;
  }
  if (is_block_producing(node) || is_blockquote_node(node)) {
    flush_li_buffer(ib, out, ctx);
    flatten_li_children(node, ib, out, ctx);
    // A code block can't be nested in a list item, so its lines become
    // separate items, like lines split by <br>.
    if (is_code_block_node(node) && has_code_line_break(ib->data, ib->len)) {
      li_code_line_ctx_t line_ctx = {out, ctx};
      split_code_lines(ib->data, ib->len, emit_li_code_line, &line_ctx);
      buffer_clear(ib);
      return;
    }
    flush_li_buffer(ib, out, ctx);
    return;
  }
  walk_node(node, ib, ctx->inherited);
}

/* ------------------------------------------------------------------ */
/*  walk_children — the main child-iteration driver                    */
/* ------------------------------------------------------------------ */

static void walk_children(GumboNode *node, buffer_t *out,
                          const custom_style_t *inherited) {
  if (!is_element(node))
    return;

  GumboVector *children = &node->v.element.children;
  bool parent_is_list = is_list_node(node);

  /* Detect mixed content: does the parent have any block-producing child? */
  bool has_block = false;
  for (unsigned int j = 0; j < children->length; j++) {
    if (is_block_producing(children->data[j])) {
      has_block = true;
      break;
    }
  }

  unsigned int i = 0;
  while (i < children->length) {
    GumboNode *child = children->data[i];

    /* Flatten list-inside-list */
    if (parent_is_list && is_list_node(child)) {
      walk_children(child, out, inherited);
      i++;
      continue;
    }

    /* Merge consecutive blockquotes, flattening content into <p>s */
    if (is_blockquote_node(child)) {
      buffer_append_str(out, "<blockquote>");
      buffer_t bq_ib = buffer_create(64);
      while (i < children->length && is_blockquote_node(children->data[i])) {
        flatten_bq_children(children->data[i], &bq_ib, out, inherited);
        i++;
      }
      flush_inline_p(&bq_ib, out, NULL);
      free(bq_ib.data);
      buffer_append_str(out, "</blockquote>");
      continue;
    }

    /* Auto-paragraph: group inline runs into <p> when mixed with blocks */
    if (has_block && !parent_is_list && !is_block_producing(child) &&
        !is_blockquote_node(child)) {
      buffer_t ib = buffer_create(64);
      while (i < children->length && !is_block_producing(children->data[i]) &&
             !is_blockquote_node(children->data[i])) {
        child = children->data[i];
        if (is_br_node(child)) {
          /* Whitespace-only buffer is layout noise; treat like empty → <br> */
          if (!flush_inline_p(&ib, out, NULL))
            buffer_append_str(out, "<br>");
          i++;
          continue;
        }
        /* Transparent inline wrapper for block/bq children */
        if (is_element(child) && has_block_or_bq_child(child)) {
          flush_inline_p(&ib, out, NULL);
          walk_children(child, out, inherited);
          i++;
          continue;
        }
        walk_node(child, &ib, inherited);
        i++;
      }
      flush_inline_p(&ib, out, NULL);
      free(ib.data);
      continue;
    }

    walk_node(child, out, inherited);
    i++;
  }
}

/* ------------------------------------------------------------------ */
/*  Code block lines                                                   */
/* ------------------------------------------------------------------ */

/** True for a `<br>`, `<br/>` or `<br ...>` tag. */
static bool is_br_tag(const char *tag, size_t tag_len) {
  return tag_len >= 4 && strncmp(tag, "<br", 3) == 0 &&
         (tag[3] == '>' || tag[3] == '/' || tag[3] == ' ');
}

/** True if normalized inline HTML has a line break: a newline in text or a
 *  <br>. Newlines inside tags (attribute values) don't count. */
static bool has_code_line_break(const char *html, size_t len) {
  size_t i = 0;
  while (i < len) {
    if (html[i] == '<') {
      const char *end = memchr(html + i, '>', len - i);
      if (!end)
        return false;
      size_t tag_len = (size_t)(end - (html + i)) + 1;
      if (is_br_tag(html + i, tag_len))
        return true;
      i += tag_len;
      continue;
    }
    if (html[i] == '\n')
      return true;
    i++;
  }
  return false;
}

/** Inline tags open at the current point of a code block, as offsets into its
 *  HTML. Grows as needed, so any nesting depth is closed and reopened. */
typedef struct {
  size_t *start;
  size_t *len;
  int depth;
  int cap;
} open_tags_t;

static void open_tags_push(open_tags_t *t, size_t start, size_t len) {
  if (t->depth == t->cap) {
    t->cap = t->cap ? t->cap * 2 : 8;
    t->start = (size_t *)realloc(t->start, (size_t)t->cap * sizeof(size_t));
    t->len = (size_t *)realloc(t->len, (size_t)t->cap * sizeof(size_t));
  }
  t->start[t->depth] = start;
  t->len[t->depth] = len;
  t->depth++;
}

/** Closes the open inline tags, hands the line to emit_line and reopens the
 *  tags for the next line. */
static void flush_code_line(buffer_t *line, const char *html,
                            const open_tags_t *open, bool has_content,
                            code_line_fn emit_line, void *ctx) {
  for (int d = open->depth - 1; d >= 0; d--) {
    const char *tag = html + open->start[d];
    size_t name_len = 1;
    while (name_len < open->len[d] && tag[name_len] != ' ' &&
           tag[name_len] != '>')
      name_len++;
    buffer_append_str(line, "</");
    buffer_append(line, tag + 1, name_len - 1);
    buffer_append_str(line, ">");
  }
  emit_line(line, has_content, ctx);
  buffer_clear(line);
  for (int d = 0; d < open->depth; d++)
    buffer_append(line, html + open->start[d], open->len[d]);
}

/**
 * Splits normalized inline HTML of a code block (from <pre> or <codeblock>)
 * into lines, since line breaks in code are significant. A line break is a
 * newline in text or a <br>. Inline tags open across a break are closed before
 * it and reopened after it. A trailing empty line (`a\n</pre>`) is dropped, as
 * browsers don't render it either.
 */
static void split_code_lines(const char *html, size_t len,
                             code_line_fn emit_line, void *ctx) {
  open_tags_t open = {NULL, NULL, 0, 0};
  buffer_t line = buffer_create(64);
  bool has_content = false;

  size_t i = 0;
  while (i < len) {
    if (html[i] == '<') {
      const char *end = memchr(html + i, '>', len - i);
      size_t tag_len = end ? (size_t)(end - (html + i)) + 1 : len - i;
      const char *tag = html + i;
      if (is_br_tag(tag, tag_len)) {
        flush_code_line(&line, html, &open, has_content, emit_line, ctx);
        has_content = false;
      } else {
        buffer_append(&line, tag, tag_len);
        if (tag_len > 1 && tag[1] == '/') {
          if (open.depth > 0)
            open.depth--;
        } else if (tag_len > 1 && tag[tag_len - 2] == '/') {
          has_content = true; /* self-closing, e.g. <img /> */
        } else {
          open_tags_push(&open, i, tag_len);
        }
      }
      i += tag_len;
      continue;
    }
    if (html[i] == '\n') {
      flush_code_line(&line, html, &open, has_content, emit_line, ctx);
      has_content = false;
    } else {
      buffer_append(&line, &html[i], 1);
      has_content = true;
    }
    i++;
  }
  if (has_content)
    flush_code_line(&line, html, &open, true, emit_line, ctx);
  free(line.data);
  free(open.start);
  free(open.len);
}

typedef struct {
  buffer_t *out;
  GumboElement *align_el; /* text-align source for each <p>; may be NULL */
} code_p_ctx_t;

/** Emits a code line as a <p>, or an empty one as <br>. */
static void emit_code_line_p(buffer_t *line, bool has_content, void *ctx) {
  code_p_ctx_t *c = (code_p_ctx_t *)ctx;
  if (has_content) {
    buffer_append_str(c->out, "<p");
    if (c->align_el)
      emit_alignment(c->align_el, "p", c->out);
    buffer_append_str(c->out, ">");
    buffer_append(c->out, line->data, line->len);
    buffer_append_str(c->out, "</p>");
  } else {
    buffer_append_str(c->out, "<br>");
  }
}

/** Emits a code block's inline HTML as one <p> per line (see
 *  split_code_lines). An empty line becomes <br>. Each <p> gets the
 *  text-align of align_el, if given. */
static void emit_code_lines(const char *html, size_t len, buffer_t *out,
                            GumboElement *align_el) {
  code_p_ctx_t ctx = {out, align_el};
  if (!has_code_line_break(html, len)) {
    buffer_t line = {(char *)html, len, len};
    emit_code_line_p(&line, true, &ctx);
    return;
  }
  split_code_lines(html, len, emit_code_line_p, &ctx);
}

/* ------------------------------------------------------------------ */
/*  walk_node — process a single DOM node                              */
/* ------------------------------------------------------------------ */

static void walk_node(GumboNode *node, buffer_t *out,
                      const custom_style_t *inherited) {
  if (!node)
    return;

  /* Text node */
  if (is_text(node)) {
    const char *text_raw = node->v.text.text;
    if (text_raw) {
      size_t text_len = strlen(text_raw);
      bool wrap = inherited && !is_layout_whitespace(node);
      if (wrap)
        emit_custom_style_open(out, *inherited);
      for (size_t i = 0; i < text_len; i++) {
        char c = text_raw[i];
        switch (c) {
        case '<':
          buffer_append_str(out, "&lt;");
          break;
        case '>':
          buffer_append_str(out, "&gt;");
          break;
        case '&':
          buffer_append_str(out, "&amp;");
          break;
        default:
          buffer_append(out, &c, 1);
          break;
        }
      }
      if (wrap)
        buffer_append_str(out, "</span>");
    }
    return;
  }

  if (!is_element(node)) {
    walk_children(node, out, inherited);
    return;
  }

  GumboElement *el = &node->v.element;
  char name_buf[64];
  if (!get_tag_name(node, name_buf, sizeof(name_buf))) {
    walk_children(node, out, inherited);
    return;
  }

  /* Strip <meta>, <style>, <script>, <title>, <link> */
  if (strcmp(name_buf, "meta") == 0 || strcmp(name_buf, "style") == 0 ||
      strcmp(name_buf, "script") == 0 || strcmp(name_buf, "title") == 0 ||
      strcmp(name_buf, "link") == 0)
    return;

  /* Google Docs wrapper */
  if (is_google_docs_wrapper(el, name_buf)) {
    walk_children(node, out, inherited);
    return;
  }

  const char *out_name = canonical_name(name_buf);
  if (!out_name)
    out_name = name_buf;

  tag_class_t cls = classify_tag(name_buf);

  /* --- <span>: CSS style → inline tags --- */
  if (strcmp(name_buf, "span") == 0) {
    const char *sval = get_attr(el, "style");
    size_t slen = sval ? strlen(sval) : 0;
    css_styles_t s = parse_css_style(sval, slen);

    // own properties override the inherited ones
    custom_style_t own = s.custom;
    custom_style_t style = {{NULL, 0}, {NULL, 0}, {NULL, 0}, {NULL, 0}};
    if (inherited)
      style = *inherited;
    if (own.fg.len)
      style.fg = own.fg;
    if (own.bg.len)
      style.bg = own.bg;
    if (own.font_size.len)
      style.font_size = own.font_size;
    if (own.font_family.len)
      style.font_family = own.font_family;

    const custom_style_t *children_style = inherited;
    bool wrap = false;
    if (!custom_style_is_empty(own)) {
      // if there are no nested spans deeper, we can emit a wrapper immediately,
      // otherwise we hold off with that and we'll emit span tags deeper, after flattening
      if (has_styled_span_descendant(node)) {
        children_style = &style;
      } else {
        wrap = true;
        children_style = NULL;
      }
    }
    if (wrap) {
      emit_custom_style_open(out, style);
    }

    // handle inner formatting (<b>, <i>, etc.) and children
    emit_styles_open(out, s);
    walk_children(node, out, children_style);
    emit_styles_close(out, s);

    // close the wrapper span
    if (wrap) {
      buffer_append_str(out, "</span>");
    }

    return;
  }

  /* --- <div>: becomes <p> or passes through --- */
  if (strcmp(name_buf, "div") == 0) {
    const char *sval = get_attr(el, "style");
    size_t slen = sval ? strlen(sval) : 0;
    css_styles_t s = parse_css_style(sval, slen);

    if (is_purely_inline(node)) {
      /* Split on <br> into separate <p>s */
      buffer_t pb = buffer_create(64);
      GumboVector *div_children = &el->children;
      for (unsigned int di = 0; di < div_children->length; di++) {
        GumboNode *dc = div_children->data[di];
        if (is_br_node(dc)) {
          if (pb.len > 0) {
            buffer_append_str(out, "<p>");
            emit_styles_open(out, s);
            buffer_append(out, pb.data, pb.len);
            emit_styles_close(out, s);
            buffer_append_str(out, "</p>");
          } else {
            buffer_append_str(out, "<br>");
          }
          buffer_clear(&pb);
          continue;
        }
        walk_node(dc, &pb, inherited);
      }
      if (pb.len > 0) {
        buffer_append_str(out, "<p>");
        emit_styles_open(out, s);
        buffer_append(out, pb.data, pb.len);
        emit_styles_close(out, s);
        buffer_append_str(out, "</p>");
      }
      free(pb.data);
    } else {
      emit_styles_open(out, s);
      walk_children(node, out, inherited);
      emit_styles_close(out, s);
    }
    return;
  }

  /* --- Table elements --- */
  if (is_table_tag(name_buf)) {
    if (strcmp(name_buf, "td") == 0 || strcmp(name_buf, "th") == 0) {
      walk_children(node, out, inherited);
      /* Check if there's a next sibling element */
      GumboNode *parent = node->parent;
      if (parent && is_element(parent)) {
        GumboVector *siblings = &parent->v.element.children;
        unsigned int my_idx = node->index_within_parent;
        /* Find next element sibling */
        bool has_next_el = false;
        for (unsigned int si = my_idx + 1; si < siblings->length; si++) {
          GumboNode *sib = siblings->data[si];
          if (is_element(sib)) {
            has_next_el = true;
            break;
          }
        }
        if (has_next_el)
          buffer_append_str(out, " ");
      }
    } else if (strcmp(name_buf, "tr") == 0) {
      buffer_t row = buffer_create(64);
      walk_children(node, &row, inherited);
      if (row.len > 0) {
        buffer_append_str(out, "<p>");
        buffer_append(out, row.data, row.len);
        buffer_append_str(out, "</p>");
      }
      free(row.data);
    } else {
      walk_children(node, out, inherited);
    }
    return;
  }

  /* --- Remaining tags handled by class --- */
  switch (cls) {
  case TAG_CLASS_PASS:
  case TAG_CLASS_SKIP:
    walk_children(node, out, inherited);
    break;

  case TAG_CLASS_SELF_CLOSING:
    buffer_append_str(out, "<");
    buffer_append_str(out, out_name);
    emit_attributes(el, out_name, out);
    buffer_append_str(out, strcmp(out_name, "img") == 0 ? " />" : ">");
    break;

  case TAG_CLASS_INLINE:
  case TAG_CLASS_BLOCK: {
    const char *sval = get_attr(el, "style");
    size_t slen = sval ? strlen(sval) : 0;
    css_styles_t es = extra_styles(parse_css_style(sval, slen), out_name);

    /* <li>: always flatten */
    if (strcmp(out_name, "li") == 0) {
      GumboNode *nested_lists[16];
      int nested_count = 0;
      buffer_t li_ib = buffer_create(64);
      li_ctx_t ctx = {el, es, nested_lists, &nested_count,
                      16, false, inherited};
      flatten_li_children(node, &li_ib, out, &ctx);
      flush_li_buffer(&li_ib, out, &ctx);

      /* if nothing emitted - the <li> is empty, we add it manually */
      if (!ctx.has_emitted) {
        buffer_append_str(out, "<li");
        emit_attributes(el, "li", out);
        buffer_append_str(out, "></li>");
      }

      free(li_ib.data);
      for (int k = 0; k < nested_count; k++)
        walk_children(nested_lists[k], out, inherited);
      break;
    }

    /* <codeblock>: wrap inline content in a <p> per line */
    if (strcmp(out_name, "codeblock") == 0) {
      buffer_append_str(out, "<codeblock>");
      if (is_purely_inline(node)) {
        buffer_t code = buffer_create(64);
        walk_children(node, &code, inherited);
        emit_code_lines(code.data, code.len, out, NULL);
        free(code.data);
      } else {
        walk_children(node, out, inherited);
      }
      buffer_append_str(out, "</codeblock>");
      break;
    }

    /* Generic block/inline tag */
    buffer_append_str(out, "<");
    buffer_append_str(out, out_name);
    emit_attributes(el, out_name, out);
    buffer_append_str(out, ">");
    emit_styles_open(out, es);
    walk_children(node, out, inherited);
    emit_styles_close(out, es);
    buffer_append_str(out, "</");
    buffer_append_str(out, out_name);
    buffer_append_str(out, ">");
    break;
  }
  }
}

/* ------------------------------------------------------------------ */
/*  Find <body> element from parse output                              */
/* ------------------------------------------------------------------ */

static GumboNode *find_body(GumboNode *root) {
  if (!root || !is_element(root))
    return root;
  GumboVector *children = &root->v.element.children;
  for (unsigned int i = 0; i < children->length; i++) {
    GumboNode *child = children->data[i];
    if (is_element(child) && child->v.element.tag == GUMBO_TAG_BODY)
      return child;
  }
  return root;
}

/* ------------------------------------------------------------------ */
/*  Nesting depth limit                                                */
/* ------------------------------------------------------------------ */

/**
 * The walkers above recurse once per level of nesting, and so does Gumbo when
 * it frees its tree, so a deeply nested document would overflow the stack.
 * A document with a node more than this many levels below the document node
 * is not normalized.
 */
#define MAX_NESTING_DEPTH 128

static GumboVector *node_children(GumboNode *node) {
  if (node->type == GUMBO_NODE_DOCUMENT)
    return &node->v.document.children;
  return is_element(node) ? &node->v.element.children : NULL;
}

/** True if no node is more than max_depth levels below the given one. */
static bool fits_nesting_depth(GumboNode *node, int max_depth) {
  GumboVector *children = node_children(node);
  if (!children || children->length == 0)
    return true;
  if (max_depth == 0)
    return false;
  for (unsigned int i = 0; i < children->length; i++) {
    if (!fits_nesting_depth(children->data[i], max_depth - 1))
      return false;
  }
  return true;
}

/**
 * Frees a parse tree that is too deep for gumbo_destroy_output, which recurses
 * once per level: the tree is taken apart leaf by leaf first.
 */
static void destroy_deep_output(GumboOutput *output) {
  GumboOptions options = kGumboDefaultOptions;
  GumboNode *node = output->document;
  for (;;) {
    GumboVector *children = node_children(node);
    if (children && children->length > 0) {
      GumboNode *last = children->data[children->length - 1];
      last->parent = node;
      node = last;
      continue;
    }
    if (node == output->document)
      break;
    GumboNode *parent = node->parent;
    node_children(parent)->length--;
    gumbo_destroy_node(&options, node);
    node = parent;
  }
  gumbo_destroy_output(&kGumboDefaultOptions, output);
}

/* ------------------------------------------------------------------ */
/*  Public API                                                         */
/* ------------------------------------------------------------------ */

char *normalize_html(const char *html, size_t len) {
  if (!html || len == 0)
    return NULL;

  GumboOutput *output =
      gumbo_parse_with_options(&kGumboDefaultOptions, html, len);
  if (!output)
    return NULL;

  if (!fits_nesting_depth(output->document, MAX_NESTING_DEPTH)) {
    destroy_deep_output(output);
    return NULL;
  }

  GumboNode *body = find_body(output->root);
  if (!body)
    body = output->root;

  buffer_t buf = buffer_create(len * 2);
  walk_children(body, &buf, NULL);

  gumbo_destroy_output(&kGumboDefaultOptions, output);
  return buffer_finish(&buf);
}

void free_normalized_html(char *result) { free(result); }
