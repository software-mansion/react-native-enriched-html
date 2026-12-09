@file:JvmName("LinkRegexUtils")

package com.swmansion.enriched.common

import java.util.regex.Pattern

// Whether the regex can match the whole text.
fun Pattern.fullyMatches(text: CharSequence): Boolean {
  if (text.isEmpty()) return false
  return matcher(text).matches()
}
