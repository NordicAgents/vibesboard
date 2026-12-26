import AVFoundation
import ExpoModulesCore
import Speech
import UIKit

// A permission sheet or recognition callback may finish after the user
// stopped or started another turn. Only accept the currently active job.
final class Dictation {
  private var pending: (id: UUID, promise: Promise)?
  private var recognizer: SFSpeechRecognizer?
  private var task: SFSpeechRecognitionTask?
  private var audio: AVAudioEngine?
  private var request: SFSpeechAudioBufferRecognitionRequest?
  private var savedSession: (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?
  private var interruption: NSObjectProtocol?
  private var silenceTimer: DispatchWorkItem?
  private var deadline: DispatchWorkItem?
  private let unavailable = "On-device speech is unavailable. Check your language settings or type your message."

  func prepare(_ promise: Promise) {
    stop()
    guard let recognizer = SFSpeechRecognizer(), recognizer.supportsOnDeviceRecognition else {
      promise.reject("ERR_OFFLINE_SPEECH", unavailable)
      return
    }
    let id = UUID()
    pending = (id, promise)
    SFSpeechRecognizer.requestAuthorization { [weak self] status in
      DispatchQueue.main.async {
        guard let self, self.pending?.id == id else { return }
        guard status == .authorized else {
          self.finish(error: "Allow speech recognition in Settings or type your message.")
          return
        }
        AVAudioSession.sharedInstance().requestRecordPermission { [weak self] allowed in
          DispatchQueue.main.async {
            guard let self, self.pending?.id == id else { return }
            if allowed {
              self.finish()
            } else {
              self.finish(error: "Allow microphone access in Settings or type your message.")
            }
          }
        }
      }
    }
  }

  func listen(_ promise: Promise) {
    stop()
    guard UIApplication.shared.applicationState != .background,
          AVAudioSession.sharedInstance().recordPermission == .granted,
          SFSpeechRecognizer.authorizationStatus() == .authorized,
          let recognizer = SFSpeechRecognizer(), recognizer.supportsOnDeviceRecognition,
          recognizer.isAvailable else {
      promise.reject("ERR_OFFLINE_SPEECH", unavailable)
      return
    }
    let id = UUID()
    pending = (id, promise)
    self.recognizer = recognizer
    let request = SFSpeechAudioBufferRecognitionRequest()
    request.requiresOnDeviceRecognition = true
    request.shouldReportPartialResults = true
    self.request = request
    do {
      try startAudio(request, id: id)
    } catch {
      finish(error: "Could not open the microphone. Check your audio settings and try again.")
      return
    }
    task = recognizer.recognitionTask(with: request) { [weak self] result, error in
      DispatchQueue.main.async {
        guard let self, self.pending?.id == id else { return }
        if let result, result.isFinal {
          self.finish(text: result.bestTranscription.formattedString)
        } else if error != nil {
          self.finish(error: "On-device listening stopped. Try again or type your message.")
        } else if result != nil && self.audio != nil {
          // A pause ends the utterance. Only a final result may reach the server.
          self.endAfterSilence(id: id)
        }
      }
    }
    setDeadline(id: id, seconds: 30)
    let initial = DispatchWorkItem { [weak self] in
      guard let self, self.pending?.id == id else { return }
      self.finish(error: "No speech detected. Try again or type your message.")
    }
    silenceTimer = initial
    DispatchQueue.main.asyncAfter(deadline: .now() + 10, execute: initial)
  }

  private func startAudio(_ request: SFSpeechAudioBufferRecognitionRequest, id: UUID) throws {
    let session = AVAudioSession.sharedInstance()
    savedSession = (session.category, session.mode, session.categoryOptions)
    try session.setCategory(.record, mode: .measurement)
    try session.setActive(true)
    interruption = NotificationCenter.default.addObserver(
      forName: AVAudioSession.interruptionNotification, object: session, queue: .main
    ) { [weak self] _ in
      guard let self, self.pending?.id == id else { return }
      self.stop()
    }
    let engine = AVAudioEngine()
    let input = engine.inputNode
    let format = input.outputFormat(forBus: 0)
    guard format.sampleRate > 0, format.channelCount > 0 else {
      throw NSError(domain: "VibesboardSpeech", code: 1)
    }
    input.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
      request.append(buffer)
    }
    audio = engine
    engine.prepare()
    try engine.start()
  }

  private func endAfterSilence(id: UUID) {
    silenceTimer?.cancel()
    let timeout = DispatchWorkItem { [weak self] in
      guard let self, self.pending?.id == id else { return }
      self.stopAudio()
      self.setDeadline(id: id, seconds: 5)
    }
    silenceTimer = timeout
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.6, execute: timeout)
  }

  private func setDeadline(id: UUID, seconds: TimeInterval) {
    deadline?.cancel()
    let timeout = DispatchWorkItem { [weak self] in
      guard let self, self.pending?.id == id else { return }
      self.finish(error: "Speech timed out. Try a shorter phrase or type your message.")
    }
    deadline = timeout
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: timeout)
  }

  private func stopAudio() {
    if let engine = audio {
      engine.stop()
      engine.inputNode.removeTap(onBus: 0)
      audio = nil
    }
    if let observer = interruption { NotificationCenter.default.removeObserver(observer) }
    interruption = nil
    request?.endAudio()
    request = nil
    if let (category, mode, options) = savedSession {
      savedSession = nil
      let session = AVAudioSession.sharedInstance()
      try? session.setActive(false, options: .notifyOthersOnDeactivation)
      try? session.setCategory(category, mode: mode, options: options)
    }
  }

  func stop() { finish() }

  private func finish(text: String? = nil, error: String? = nil) {
    guard let item = pending else { return }
    pending = nil
    silenceTimer?.cancel()
    silenceTimer = nil
    deadline?.cancel()
    deadline = nil
    stopAudio()
    task?.cancel()
    task = nil
    recognizer = nil
    if let error {
      item.promise.reject("ERR_DICTATION", error)
    } else if let text {
      item.promise.resolve(text)
    } else {
      item.promise.resolve()
    }
  }
}
