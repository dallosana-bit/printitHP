package expo.modules.pdfpages

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Matrix
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import android.os.ParcelFileDescriptor
import android.provider.OpenableColumns
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.util.UUID
import kotlin.math.min

internal class PdfOpenException(message: String, cause: Throwable? = null) :
  CodedException(message, cause)

internal class PdfRenderException(message: String, cause: Throwable? = null) :
  CodedException(message, cause)

/**
 * Turns PDF pages into JPEG files using Android's built-in PdfRenderer.
 *
 * Many home printers (this project's HP Ink Tank among them) cannot read PDF
 * and only accept images, so each page is rasterised on the phone first.
 */
class PdfPagesModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val workDir: File
    get() = File(context.cacheDir, "pdf-pages").apply { mkdirs() }

  override fun definition() = ModuleDefinition {
    Name("PdfPages")

    // Copies the document into the app's cache (content:// streams from other
    // apps are not always seekable, which PdfRenderer requires) and reports
    // its page count and first-page size in PDF points (1/72 inch).
    AsyncFunction("open") { uri: String ->
      val source = Uri.parse(uri)
      val name = displayName(source)
      val local = File(workDir, "${UUID.randomUUID()}.pdf")

      try {
        val input = if (source.scheme == "content") {
          context.contentResolver.openInputStream(source)
        } else {
          File(requireNotNull(source.path) { "Missing file path" }).inputStream()
        } ?: throw PdfOpenException("The file could not be opened.")
        input.use { stream -> local.outputStream().use { stream.copyTo(it) } }
      } catch (e: CodedException) {
        throw e
      } catch (e: Exception) {
        local.delete()
        throw PdfOpenException("The file could not be read.", e)
      }

      try {
        withRenderer(local) { renderer ->
          if (renderer.pageCount == 0) throw PdfOpenException("This PDF has no pages.")
          renderer.openPage(0).use { page ->
            mapOf(
              "uri" to Uri.fromFile(local).toString(),
              "name" to name,
              "pageCount" to renderer.pageCount,
              "width" to page.width,
              "height" to page.height
            )
          }
        }
      } catch (e: Exception) {
        local.delete()
        throw e
      }
    }

    // Renders one page, scaled to fit and centred on a white canvas of exactly
    // width x height pixels, and writes it as a JPEG. Landscape pages are
    // turned to match a portrait canvas (and vice versa) when autoRotate is on.
    AsyncFunction("renderPage") { uri: String, pageIndex: Int, width: Int, height: Int, quality: Int, autoRotate: Boolean ->
      val file = File(requireNotNull(Uri.parse(uri).path) { "Missing file path" })
      if (width <= 0 || height <= 0 || width.toLong() * height > 40_000_000L) {
        throw PdfRenderException("Unsupported page image size ${width}x$height.")
      }

      withRenderer(file) { renderer ->
        if (pageIndex < 0 || pageIndex >= renderer.pageCount) {
          throw PdfRenderException("Page ${pageIndex + 1} does not exist.")
        }
        renderer.openPage(pageIndex).use { page ->
          val pageWidth = page.width.toFloat()
          val pageHeight = page.height.toFloat()
          val rotate = autoRotate && (pageWidth > pageHeight) != (width > height) &&
            pageWidth != pageHeight

          val matrix = Matrix()
          val contentWidth: Float
          val contentHeight: Float
          if (rotate) {
            // Quarter turn clockwise, then shift back into positive coordinates.
            matrix.setRotate(90f)
            matrix.postTranslate(pageHeight, 0f)
            contentWidth = pageHeight
            contentHeight = pageWidth
          } else {
            contentWidth = pageWidth
            contentHeight = pageHeight
          }
          val scale = min(width / contentWidth, height / contentHeight)
          matrix.postScale(scale, scale)
          matrix.postTranslate(
            (width - contentWidth * scale) / 2f,
            (height - contentHeight * scale) / 2f
          )

          val bitmap = try {
            Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
          } catch (e: OutOfMemoryError) {
            throw PdfRenderException("Not enough memory to prepare this page.", e)
          }
          try {
            // PDF pages are transparent where nothing is drawn; paper is white.
            bitmap.eraseColor(Color.WHITE)
            page.render(bitmap, null, matrix, PdfRenderer.Page.RENDER_MODE_FOR_PRINT)

            val output = File(workDir, "${UUID.randomUUID()}.jpg")
            FileOutputStream(output).use { stream ->
              bitmap.compress(Bitmap.CompressFormat.JPEG, quality.coerceIn(1, 100), stream)
            }
            mapOf(
              "uri" to Uri.fromFile(output).toString(),
              "width" to width,
              "height" to height,
              "size" to output.length().toDouble()
            )
          } finally {
            bitmap.recycle()
          }
        }
      }
    }

    // Removes every file this module created (imported PDFs and page images).
    AsyncFunction("clearCache") {
      workDir.listFiles()?.forEach { it.delete() }
    }
  }

  private fun <T> withRenderer(file: File, block: (PdfRenderer) -> T): T {
    val descriptor = try {
      ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY)
    } catch (e: Exception) {
      throw PdfOpenException("The file could not be opened.", e)
    }
    val renderer = try {
      PdfRenderer(descriptor)
    } catch (e: SecurityException) {
      descriptor.close()
      throw PdfOpenException("This PDF is password-protected.", e)
    } catch (e: Exception) {
      descriptor.close()
      throw PdfOpenException("This file is not a PDF that Android can read.", e)
    }
    // Closing the renderer also closes the descriptor.
    return renderer.use(block)
  }

  private fun displayName(uri: Uri): String {
    if (uri.scheme == "content") {
      try {
        context.contentResolver
          .query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
          ?.use { cursor ->
            if (cursor.moveToFirst() && !cursor.isNull(0)) return cursor.getString(0)
          }
      } catch (_: Exception) {
        // Fall through to the path-based name.
      }
    }
    return uri.lastPathSegment?.substringAfterLast('/') ?: "Document.pdf"
  }
}
