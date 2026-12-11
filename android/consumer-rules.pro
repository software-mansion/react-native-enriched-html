# InlineStyles and ParagraphStyles create spans with type.getDeclaredConstructor(HtmlStyle::class.java)
-keepclassmembers class com.swmansion.enriched.textinput.spans.** {
  <init>(com.swmansion.enriched.textinput.styles.HtmlStyle);
}

# The inline image pipeline reads this field to preserve the host OkHttp client.
-keepclassmembers class com.facebook.imagepipeline.backends.okhttp3.OkHttpNetworkFetcher {
  private okhttp3.Call$Factory callFactory;
}
