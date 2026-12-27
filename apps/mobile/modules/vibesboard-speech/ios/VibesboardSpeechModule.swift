import AVFoundation
import ExpoModulesCore

public final class VibesboardSpeechModule: Module {
  private let reader = Reader()
  private let dictation = Dictation()

  private func stop() {
    dictation.stop()
    reader.stop()
  }

  public func definition() -> ModuleDefinition {
    Name("VibesboardSpeech")

    AsyncFunction("prepare") { (promise: Promise) in
      self.reader.stop()
      self.dictation.prepare(promise)
    }.runOnQueue(.main)

    AsyncFunction("listen") { (promise: Promise) in
      self.reader.stop()
      self.dictation.listen(promise)
    }.runOnQueue(.main)

    AsyncFunction("speak") { (text: String, promise: Promise) in
      self.dictation.stop()
      self.reader.speak(text, promise: promise)
    }.runOnQueue(.main)

    AsyncFunction("stop") {
      self.stop()
    }.runOnQueue(.main)

    OnAppEntersBackground {
      DispatchQueue.main.async { self.stop() }
    }
    OnDestroy {
      DispatchQueue.main.async { self.stop() }
    }
  }
}

private final class Reader: NSObject, AVSpeechSynthesizerDelegate {
  private lazy var synthesizer: AVSpeechSynthesizer = {
    let engine = AVSpeechSynthesizer()
    engine.delegate = self
    return engine
  }()
  private var active: (utterance: AVSpeechUtterance, promise: Promise)?

  func speak(_ text: String, promise: Promise) {
    stop()
    let language = AVSpeechSynthesisVoice.currentLanguageCode()
    guard !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
          let voice = AVSpeechSynthesisVoice(language: language) else {
      promise.reject("ERR_SPEECH", "No system voice is available for this language.")
      return
    }
    let utterance = AVSpeechUtterance(string: text)
    utterance.voice = voice
    active = (utterance, promise)
    synthesizer.speak(utterance)
  }

  func stop() {
    guard let item = active else { return }
    active = nil
    synthesizer.stopSpeaking(at: .immediate)
    item.promise.resolve(false)
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    complete(utterance, played: true)
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
    complete(utterance, played: false)
  }

  private func complete(_ utterance: AVSpeechUtterance, played: Bool) {
    // Cancellation callbacks can arrive after the next reply starts playing.
    guard let item = active, item.utterance === utterance else { return }
    active = nil
    item.promise.resolve(played)
  }
}
