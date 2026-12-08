@file:JvmName("LinkRegexUtils")

package com.swmansion.enriched.common

import java.util.regex.Pattern

// Whether one of the regex's matches covers the whole text.
fun Pattern.fullyMatches(text: CharSequence): Boolean {
  if (text.isEmpty()) return false
  val matcher = matcher(text)
  while (matcher.find()) {
    if (matcher.start() == 0 && matcher.end() == text.length) return true
  }
  return false
}
