import ExpoModulesCore
import QuickLook
import UIKit

public final class VibesboardPreviewModule: Module {
  private let preview = Preview()

  public func definition() -> ModuleDefinition {
    Name("VibesboardPreview")

    AsyncFunction("show") { (data: Data, ext: String, promise: Promise) in
      guard let host = self.appContext?.utilities?.currentViewController() else {
        promise.reject("ERR_PREVIEW", "Could not open this attachment.")
        return
      }
      self.preview.open(data: data, ext: ext, host: host, promise: promise)
    }.runOnQueue(.main)

    AsyncFunction("close") {
      self.preview.close()
    }.runOnQueue(.main)
    OnAppEntersBackground {
      DispatchQueue.main.async { [preview = self.preview] in preview.close() }
    }
    OnDestroy {
      DispatchQueue.main.async { [preview = self.preview] in preview.close() }
    }
  }
}

private final class Preview: NSObject, QLPreviewControllerDataSource, QLPreviewControllerDelegate {
  private let formats = ["png", "jpg", "gif", "webp", "pdf", "mp4", "m4a", "mp3", "ogg", "aac"]
  private let folder = FileManager.default.temporaryDirectory.appendingPathComponent("VibesboardPreview", isDirectory: true)
  private var active: (url: URL, promise: Promise, controller: QLPreviewController)?

  override init() {
    super.init()
    // Clear remnants of a preview interrupted by termination.
    try? FileManager.default.removeItem(at: folder)
  }

  func open(data: Data, ext: String, host: UIViewController, promise: Promise) {
    guard active == nil, formats.contains(ext), (1...16_000_000).contains(data.count),
          host.viewIfLoaded?.window != nil, host.presentedViewController == nil,
          UIApplication.shared.applicationState == .active else {
      promise.reject("ERR_PREVIEW", "Could not open this attachment.")
      return
    }
    let url = folder.appendingPathComponent(UUID().uuidString).appendingPathExtension(ext)
    do {
      try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
      try data.write(to: url, options: [.atomic, .completeFileProtection])
      guard QLPreviewController.canPreview(url as NSURL) else {
        try? FileManager.default.removeItem(at: url)
        promise.reject("ERR_PREVIEW", "This phone cannot preview this format.")
        return
      }
      let controller = QLPreviewController()
      active = (url, promise, controller)
      controller.dataSource = self
      controller.delegate = self
      controller.modalPresentationStyle = .fullScreen
      host.present(controller, animated: true)
    } catch {
      try? FileManager.default.removeItem(at: url)
      promise.reject("ERR_PREVIEW", "Could not prepare a local preview.")
    }
  }

  func close() {
    guard let item = active else { return }
    active = nil
    item.controller.delegate = nil
    item.controller.dataSource = nil
    if item.controller.presentingViewController != nil {
      item.controller.dismiss(animated: false)
    }
    try? FileManager.default.removeItem(at: item.url)
    item.promise.resolve()
  }

  func previewControllerDidDismiss(_ controller: QLPreviewController) {
    if controller === active?.controller { close() }
  }

  func numberOfPreviewItems(in controller: QLPreviewController) -> Int {
    active == nil ? 0 : 1
  }

  func previewController(_ controller: QLPreviewController, previewItemAt index: Int) -> QLPreviewItem {
    (active?.url ?? folder) as NSURL
  }
}
