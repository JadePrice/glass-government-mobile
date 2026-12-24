import AVFoundation
import ExpoModulesCore
import Foundation
import MediaPlayer

private struct SpeakPageOptions: Record {
  @Field var text: String = ""
  @Field var title: String = ""
  @Field var page: Int = 1
  @Field var totalPages: Int = 1
  @Field var rate: Double?
  @Field var voiceId: String?
}

private final class SpeechDelegateBridge: NSObject, AVSpeechSynthesizerDelegate {
  weak var owner: TtsMediaSessionModule?

  init(owner: TtsMediaSessionModule) {
    self.owner = owner
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didFinish utterance: AVSpeechUtterance) {
    owner?.handleUtteranceFinished(utterance)
  }

  func speechSynthesizer(_ synthesizer: AVSpeechSynthesizer, didCancel utterance: AVSpeechUtterance) {
    owner?.handleUtteranceCancelled(utterance)
  }
}

public class TtsMediaSessionModule: Module {
  private let synthesizer = AVSpeechSynthesizer()
  private var delegateBridge: SpeechDelegateBridge?

  private var currentTitle: String = ""
  private var currentPage: Int = 1
  private var currentTotalPages: Int = 1
  private var currentRate: Double = 1.0
  private var currentVoiceId: String?
  private var currentUtterance: AVSpeechUtterance?
  private var isReplacingOrStopping = false
  private var isPausedByInterruption = false

  private var playTarget: Any?
  private var pauseTarget: Any?
  private var toggleTarget: Any?
  private var nextTarget: Any?
  private var prevTarget: Any?
  private var interruptionObserver: NSObjectProtocol?

  public func definition() -> ModuleDefinition {
    Name("TtsMediaSession")

    Events(
      "onRemotePlay",
      "onRemotePause",
      "onRemoteNextPage",
      "onRemotePrevPage",
      "onPageFinished",
      "onStopped",
      "onError"
    )

    OnCreate {
      DispatchQueue.main.async { [weak self] in
        guard let self = self else { return }
        let bridge = SpeechDelegateBridge(owner: self)
        self.delegateBridge = bridge
        self.synthesizer.delegate = bridge
        self.setupRemoteCommands()
        self.setupInterruptionObserver()
      }
    }

    OnDestroy {
      DispatchQueue.main.async { [weak self] in
        self?.teardown()
      }
    }

    AsyncFunction("speakPage") { (options: SpeakPageOptions) in
      try await MainActor.run {
        try self.speakPageOnMain(options)
      }
    }

    AsyncFunction("pause") {
      await MainActor.run {
        self.pauseOnMain()
      }
    }

    AsyncFunction("resume") {
      try await MainActor.run {
        try self.resumeOnMain()
      }
    }

    AsyncFunction("stop") {
      await MainActor.run {
        self.stopOnMain()
      }
    }

    AsyncFunction("setRate") { (rate: Double) in
      await MainActor.run {
        self.setRateOnMain(rate)
      }
    }

    AsyncFunction("getVoices") { () -> [[String: String]] in
      return AVSpeechSynthesisVoice.speechVoices().map { voice in
        [
          "id": voice.identifier,
          "name": voice.name,
          "language": voice.language
        ]
      }
    }
  }

  private func activateAudioSession() throws {
    let session = AVAudioSession.sharedInstance()
    try session.setCategory(.playback, mode: .spokenAudio, options: [])
    try session.setActive(true)
  }

  private func speakPageOnMain(_ options: SpeakPageOptions) throws {
    try activateAudioSession()

    currentTitle = options.title
    currentPage = max(1, options.page)
    currentTotalPages = max(1, options.totalPages)
    if let rate = options.rate {
      currentRate = min(2.0, max(0.5, rate))
    }
    currentVoiceId = options.voiceId
    isPausedByInterruption = false

    if synthesizer.isSpeaking || synthesizer.isPaused {
      isReplacingOrStopping = true
      synthesizer.stopSpeaking(at: .immediate)
    }

    let utterance = AVSpeechUtterance(string: options.text)
    utterance.rate = Self.mapSpeechRate(currentRate)
    if let voiceId = currentVoiceId, !voiceId.isEmpty {
      utterance.voice = AVSpeechSynthesisVoice(identifier: voiceId)
    }

    isReplacingOrStopping = false
    currentUtterance = utterance
    updateNowPlayingInfo(isPlaying: true)
    synthesizer.speak(utterance)
  }

  private func pauseOnMain() {
    guard synthesizer.isSpeaking, !synthesizer.isPaused else { return }
    synthesizer.pauseSpeaking(at: .word)
    updateNowPlayingInfo(isPlaying: false)
  }

  private func resumeOnMain() throws {
    try activateAudioSession()
    isPausedByInterruption = false
    if synthesizer.isPaused {
      synthesizer.continueSpeaking()
      updateNowPlayingInfo(isPlaying: true)
    }
  }

  private func stopOnMain() {
    isPausedByInterruption = false
    isReplacingOrStopping = true
    currentUtterance = nil
    if synthesizer.isSpeaking || synthesizer.isPaused {
      synthesizer.stopSpeaking(at: .immediate)
    }
    isReplacingOrStopping = false
    MPNowPlayingInfoCenter.default().nowPlayingInfo = nil
    try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
  }

  private func setRateOnMain(_ rate: Double) {
    currentRate = min(2.0, max(0.5, rate))
    let isPlaying = synthesizer.isSpeaking && !synthesizer.isPaused
    updateNowPlayingInfo(isPlaying: isPlaying)
  }

  private func updateNowPlayingInfo(isPlaying: Bool) {
    let artistLabel = "Page \(currentPage) of \(currentTotalPages) · Machine-read audio"
    MPNowPlayingInfoCenter.default().nowPlayingInfo = [
      MPMediaItemPropertyTitle: currentTitle,
      MPMediaItemPropertyArtist: artistLabel,
      MPNowPlayingInfoPropertyPlaybackRate: isPlaying ? currentRate : 0.0,
      MPNowPlayingInfoPropertyMediaType: MPNowPlayingInfoMediaType.audio.rawValue
    ]
  }

  private func setupRemoteCommands() {
    let center = MPRemoteCommandCenter.shared()
    center.playCommand.isEnabled = true
    center.pauseCommand.isEnabled = true
    center.togglePlayPauseCommand.isEnabled = true
    center.nextTrackCommand.isEnabled = true
    center.previousTrackCommand.isEnabled = true

    playTarget = center.playCommand.addTarget { [weak self] _ in
      self?.sendEvent("onRemotePlay", [:])
      return .success
    }

    pauseTarget = center.pauseCommand.addTarget { [weak self] _ in
      self?.sendEvent("onRemotePause", [:])
      return .success
    }

    toggleTarget = center.togglePlayPauseCommand.addTarget { [weak self] _ in
      guard let self = self else { return .commandFailed }
      if self.synthesizer.isSpeaking && !self.synthesizer.isPaused {
        self.sendEvent("onRemotePause", [:])
      } else {
        self.sendEvent("onRemotePlay", [:])
      }
      return .success
    }

    nextTarget = center.nextTrackCommand.addTarget { [weak self] _ in
      self?.sendEvent("onRemoteNextPage", [:])
      return .success
    }

    prevTarget = center.previousTrackCommand.addTarget { [weak self] _ in
      self?.sendEvent("onRemotePrevPage", [:])
      return .success
    }
  }

  private func setupInterruptionObserver() {
    interruptionObserver = NotificationCenter.default.addObserver(
      forName: AVAudioSession.interruptionNotification,
      object: AVAudioSession.sharedInstance(),
      queue: .main
    ) { [weak self] notification in
      self?.handleAudioInterruption(notification)
    }
  }

  private func handleAudioInterruption(_ notification: Notification) {
    guard
      let userInfo = notification.userInfo,
      let typeRaw = userInfo[AVAudioSessionInterruptionTypeKey] as? UInt,
      let interruptionType = AVAudioSession.InterruptionType(rawValue: typeRaw)
    else {
      return
    }

    switch interruptionType {
    case .began:
      if synthesizer.isSpeaking && !synthesizer.isPaused {
        isPausedByInterruption = true
        synthesizer.pauseSpeaking(at: .immediate)
        updateNowPlayingInfo(isPlaying: false)
        sendEvent("onRemotePause", [:])
      }
    case .ended:
      let optionsRaw = userInfo[AVAudioSessionInterruptionOptionKey] as? UInt ?? 0
      let options = AVAudioSession.InterruptionOptions(rawValue: optionsRaw)
      if isPausedByInterruption && options.contains(.shouldResume) {
        isPausedByInterruption = false
        try? activateAudioSession()
        sendEvent("onRemotePlay", [:])
      }
    @unknown default:
      break
    }
  }

  fileprivate func handleUtteranceFinished(_ utterance: AVSpeechUtterance) {
    guard !isReplacingOrStopping, utterance === currentUtterance else {
      return
    }
    currentUtterance = nil
    sendEvent("onPageFinished", ["page": currentPage])
  }

  fileprivate func handleUtteranceCancelled(_ utterance: AVSpeechUtterance) {
    if utterance === currentUtterance {
      currentUtterance = nil
    }
  }

  private func teardown() {
    stopOnMain()

    let center = MPRemoteCommandCenter.shared()
    if let playTarget = playTarget { center.playCommand.removeTarget(playTarget) }
    if let pauseTarget = pauseTarget { center.pauseCommand.removeTarget(pauseTarget) }
    if let toggleTarget = toggleTarget { center.togglePlayPauseCommand.removeTarget(toggleTarget) }
    if let nextTarget = nextTarget { center.nextTrackCommand.removeTarget(nextTarget) }
    if let prevTarget = prevTarget { center.previousTrackCommand.removeTarget(prevTarget) }
    playTarget = nil
    pauseTarget = nil
    toggleTarget = nil
    nextTarget = nil
    prevTarget = nil

    if let observer = interruptionObserver {
      NotificationCenter.default.removeObserver(observer)
      interruptionObserver = nil
    }
    synthesizer.delegate = nil
    delegateBridge = nil
  }

  private static func mapSpeechRate(_ jsRate: Double) -> Float {
    let clamped = Float(min(2.0, max(0.5, jsRate)))
    let base = AVSpeechUtteranceDefaultSpeechRate
    let mapped: Float
    if clamped <= 1.0 {
      mapped = AVSpeechUtteranceMinimumSpeechRate +
        (base - AVSpeechUtteranceMinimumSpeechRate) * ((clamped - 0.5) / 0.5)
    } else {
      mapped = base + (AVSpeechUtteranceMaximumSpeechRate - base) * ((clamped - 1.0) * 0.55)
    }
    return min(AVSpeechUtteranceMaximumSpeechRate, max(AVSpeechUtteranceMinimumSpeechRate, mapped))
  }
}
