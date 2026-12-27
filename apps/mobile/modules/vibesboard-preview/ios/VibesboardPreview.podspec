Pod::Spec.new do |s|
  s.name = 'VibesboardPreview'
  s.version = '1.0.0'
  s.summary = 'Preview private Vibesboard conversation attachments.'
  s.license = 'MIT'
  s.author = 'Vibesboard'
  s.homepage = 'https://github.com/NordicAgents/vibesboard'
  s.source = { git: 'https://github.com/NordicAgents/vibesboard.git' }
  s.platform = :ios, '16.4'
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'QuickLook'
  s.source_files = '*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
