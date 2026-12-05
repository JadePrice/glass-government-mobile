Pod::Spec.new do |s|
  s.name           = 'FileHasher'
  s.version        = '1.0.0'
  s.summary        = 'Streaming 64 KB SHA-256 file verification module for Glass Government'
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
  s.frameworks     = 'Foundation', 'CryptoKit'
  s.source_files   = '**/*.{h,m,swift}'
end
