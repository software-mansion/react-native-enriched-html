# InlineStyles and ParagraphStyles create spans with type.getDeclaredConstructor(HtmlStyle::class.java)
-keepclassmembers class com.swmansion.enriched.textinput.spans.** {
  <init>(com.swmansion.enriched.textinput.styles.HtmlStyle);
}

# EnrichedImageLoader checks whether the app configured a cookie delegate.
-keepclassmembers class com.facebook.react.modules.network.ReactCookieJarContainer {
  okhttp3.CookieJar cookieJar;
}
