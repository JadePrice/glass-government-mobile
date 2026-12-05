Pod::Spec.new do |s|
  s.name           = 'TtsMediaSession'
  s.version        = '1.0.0'
  s.summary        = 'Background Read Aloud TTS with lock-screen media controls for Glass Government'
  s.license        = 'GPL-3.0-or-later'
  s.author         = 'Glass Government'
  s.homepage       = 'https://glassgovernment.org'
  s.platforms      = {
    :ios => '15.1'
  }
  s.swift_version  = '5.4'
  s.source         = { :path => '.' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks     = 'AVFoundation', 'MediaPlayer'
  s.source_files   = '**/*.{h,m,swift}'
end
