package org.glassgovernment.mobile

import android.net.Uri
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.BufferedInputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileNotFoundException
import java.security.MessageDigest

class FileHasherModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FileHasher")

    AsyncFunction("sha256File") { fileUri: String ->
      computeSha256(fileUri)
    }
  }

  private fun computeSha256(fileUri: String): String {
    val digest = MessageDigest.getInstance("SHA-256")
    val buffer = ByteArray(CHUNK_SIZE)

    openStream(fileUri).use { stream ->
      while (true) {
        val bytesRead = stream.read(buffer)
        if (bytesRead == -1) break
        if (bytesRead > 0) {
          digest.update(buffer, 0, bytesRead)
        }
      }
    }

    val hashBytes = digest.digest()
    val hex = CharArray(hashBytes.size * 2)
    for (i in hashBytes.indices) {
      val v = hashBytes[i].toInt() and 0xFF
      hex[i * 2] = HEX_CHARS[v ushr 4]
      hex[i * 2 + 1] = HEX_CHARS[v and 0x0F]
    }
    return String(hex)
  }

  private fun openStream(fileUri: String): BufferedInputStream {
    val trimmed = fileUri.trim()
    if (trimmed.isEmpty()) {
      throw IllegalArgumentException("Empty file URI")
    }

    if (trimmed.startsWith("content://")) {
      val context = appContext.reactContext
        ?: throw IllegalStateException("React context unavailable for content URI")
      val input = context.contentResolver.openInputStream(Uri.parse(trimmed))
        ?: throw FileNotFoundException("Unable to open content URI: $trimmed")
      return BufferedInputStream(input, CHUNK_SIZE)
    }

    val file = if (trimmed.startsWith("file://")) {
      val parsedPath = Uri.parse(trimmed).path ?: trimmed.removePrefix("file://")
      File(parsedPath)
    } else {
      File(trimmed)
    }

    if (!file.exists() || !file.isFile) {
      throw FileNotFoundException("File does not exist: ${file.absolutePath}")
    }

    return BufferedInputStream(FileInputStream(file), CHUNK_SIZE)
  }

  companion object {
    private const val CHUNK_SIZE = 65_536
    private val HEX_CHARS = "0123456789abcdef".toCharArray()
  }
}
