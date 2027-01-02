package com.tomo.reader

import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File
import java.security.MessageDigest

object AppUpdateInstaller {
  private const val EXPECTED_PACKAGE = "com.tomo.reader"

  @JvmStatic
  fun canInstall(context: Context): Boolean {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      context.packageManager.canRequestPackageInstalls()
    } else {
      true
    }
  }

  @JvmStatic
  fun openInstallPermissionSettings(context: Context) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val intent = Intent(
        Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
        Uri.parse("package:${context.packageName}")
      )
      intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
      context.startActivity(intent)
    }
  }

  @JvmStatic
  fun verifyApk(context: Context, path: String): String {
    val apk = File(path)
    if (!apk.isFile) {
      return "No se encontró el APK descargado"
    }

    val flags = signingFlags()
    val archive = packageArchiveInfo(context.packageManager, apk.absolutePath, flags)
      ?: return "El archivo descargado no es un APK válido"

    if (archive.packageName != EXPECTED_PACKAGE) {
      return "El APK no pertenece a Tomo"
    }

    val installed = installedPackageInfo(context.packageManager, context.packageName, flags)
      ?: return "No se pudo leer la firma de Tomo instalado"

    val archiveCode = versionCodeOf(archive)
    val installedCode = versionCodeOf(installed)
    if (archiveCode <= installedCode) {
      return "El APK descargado no es más reciente que la versión instalada"
    }

    val archiveCerts = signingCertDigests(archive)
    val installedCerts = signingCertDigests(installed)
    if (archiveCerts.isEmpty() || installedCerts.isEmpty()) {
      return "No se pudo comprobar la firma del APK"
    }
    if (archiveCerts != installedCerts) {
      return "El APK no está firmado con la clave de Tomo"
    }
    return ""
  }

  @JvmStatic
  fun install(context: Context, path: String) {
    val error = verifyApk(context, path)
    if (error.isNotEmpty()) {
      throw IllegalStateException(error)
    }
    if (!canInstall(context)) {
      throw IllegalStateException("Activa el permiso para instalar aplicaciones de Tomo")
    }

    val apk = File(path)
    val uri = FileProvider.getUriForFile(
      context,
      "${context.packageName}.fileprovider",
      apk
    )
    val intent = Intent(Intent.ACTION_VIEW).apply {
      setDataAndType(uri, "application/vnd.android.package-archive")
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
      addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    }
    Handler(Looper.getMainLooper()).post {
      context.startActivity(intent)
    }
  }

  private fun signingFlags(): Int {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      PackageManager.GET_SIGNING_CERTIFICATES
    } else {
      @Suppress("DEPRECATION")
      PackageManager.GET_SIGNATURES
    }
  }

  private fun packageArchiveInfo(
    pm: PackageManager,
    path: String,
    flags: Int
  ): PackageInfo? {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      pm.getPackageArchiveInfo(path, PackageManager.PackageInfoFlags.of(flags.toLong()))
    } else {
      @Suppress("DEPRECATION")
      pm.getPackageArchiveInfo(path, flags)
    }
  }

  private fun installedPackageInfo(
    pm: PackageManager,
    packageName: String,
    flags: Int
  ): PackageInfo? {
    return try {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        pm.getPackageInfo(packageName, PackageManager.PackageInfoFlags.of(flags.toLong()))
      } else {
        @Suppress("DEPRECATION")
        pm.getPackageInfo(packageName, flags)
      }
    } catch (_: PackageManager.NameNotFoundException) {
      null
    }
  }

  private fun versionCodeOf(info: PackageInfo): Long {
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      info.longVersionCode
    } else {
      @Suppress("DEPRECATION")
      info.versionCode.toLong()
    }
  }

  private fun signingCertDigests(info: PackageInfo): Set<String> {
    val signatures = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      val signingInfo = info.signingInfo ?: return emptySet()
      if (signingInfo.hasMultipleSigners()) {
        signingInfo.apkContentsSigners
      } else {
        signingInfo.signingCertificateHistory ?: signingInfo.apkContentsSigners
      }
    } else {
      @Suppress("DEPRECATION")
      info.signatures
    } ?: return emptySet()

    return signatures.map { signature ->
      val digest = MessageDigest.getInstance("SHA-256").digest(signature.toByteArray())
      digest.joinToString("") { byte -> "%02x".format(byte) }
    }.toSet()
  }
}
