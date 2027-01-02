package com.tomo.reader

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns

object ContentUriInfo {
  @JvmStatic
  fun displayName(context: Context, uriStr: String): String {
    return try {
      val uri = Uri.parse(uriStr)
      context.contentResolver
        .query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
        ?.use { cursor ->
          if (!cursor.moveToFirst()) {
            return@use ""
          }
          val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
          if (idx >= 0) cursor.getString(idx).orEmpty() else ""
        }
        .orEmpty()
        .ifEmpty { uri.lastPathSegment.orEmpty() }
    } catch (_: Exception) {
      ""
    }
  }

  @JvmStatic
  fun mimeType(context: Context, uriStr: String): String {
    return try {
      context.contentResolver.getType(Uri.parse(uriStr)).orEmpty()
    } catch (_: Exception) {
      ""
    }
  }
}
