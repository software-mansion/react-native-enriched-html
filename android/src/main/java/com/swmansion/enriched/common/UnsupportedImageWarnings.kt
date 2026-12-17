package com.swmansion.enriched.common

import android.content.Context
import android.graphics.ImageDecoder
import android.os.Build
import android.util.Xml
import org.xmlpull.v1.XmlPullParser
import org.xmlpull.v1.XmlPullParserException
import java.io.ByteArrayInputStream
import java.io.DataInputStream
import java.io.File
import java.io.IOException
import java.nio.ByteBuffer

private const val HEADER_LIMIT = 4096

internal fun warnOnUnsupportedImage(
  file: File,
  context: Context?,
) {
  val header =
    try {
      val length = minOf(file.length(), HEADER_LIMIT.toLong()).toInt()
      if (length == 0) return
      val prefix = ByteArray(length)
      DataInputStream(file.inputStream()).use { it.readFully(prefix) }
      prefix
    } catch (_: IOException) {
      return
    }
  warnOnUnsupportedImage(header, context)
}

internal fun warnOnUnsupportedImage(
  bytes: ByteArray,
  context: Context?,
) {
  val format = imageFormatFromHeader(bytes) ?: return
  val unsupported =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      !ImageDecoder.isMimeTypeSupported(format)
    } else {
      // ImageDecoder.isMimeTypeSupported() requires API 29.
      when (format) {
        "image/svg+xml", "image/tiff", "image/jxl" -> true
        else -> false
      }
    }
  if (unsupported) {
    EnrichedLog.warn("EnrichedHTML", "Unsupported inline image format ($format) on Android.", context = context)
  }
}

private fun imageFormatFromHeader(bytes: ByteArray): String? {
  val length = minOf(bytes.size, HEADER_LIMIT)
  val header = ByteBuffer.wrap(bytes)
  if (length >= 4) {
    // TIFF (42) and BigTIFF (43), in both byte orders.
    when (header.getInt(0)) {
      0x49492a00, 0x4d4d002a, 0x49492b00, 0x4d4d002b -> return "image/tiff"
    }
  }

  // JPEG XL can start with a raw codestream or a container signature box.
  if (length >= 2 && header.getShort(0) == 0xff0a.toShort()) return "image/jxl"
  if (length >= 12 && header.getInt(0) == 12 && header.getLong(4) == 0x4a584c200d0a870aL) {
    return "image/jxl"
  }

  if (length >= 16 && String(bytes, 4, 4, Charsets.US_ASCII) == "ftyp") {
    val boxSize = header.getInt(0)
    if (boxSize < 16 || boxSize % 4 != 0 || boxSize > length) return null

    // ISO BMFF: the major brand precedes the minor version and compatible brands.
    var offset = 8
    while (offset < boxSize) {
      when (String(bytes, offset, 4, Charsets.US_ASCII)) {
        "avif", "avis" -> return "image/avif"
        "heic", "heix", "hevc", "hevx" -> return "image/heic"
      }
      offset += if (offset == 8) 8 else 4
    }
    return null
  }

  return try {
    val parser = Xml.newPullParser()
    parser.setFeature(XmlPullParser.FEATURE_PROCESS_NAMESPACES, true)
    parser.setInput(ByteArrayInputStream(bytes, 0, length), null)
    if (parser.nextTag() == XmlPullParser.START_TAG &&
      parser.name == "svg" && parser.namespace == "http://www.w3.org/2000/svg"
    ) {
      "image/svg+xml"
    } else {
      null
    }
  } catch (_: XmlPullParserException) {
    null
  } catch (_: IOException) {
    null
  }
}
