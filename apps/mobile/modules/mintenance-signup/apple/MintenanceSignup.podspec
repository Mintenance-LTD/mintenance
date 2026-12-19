Pod::Spec.new do |s|
  s.name = 'MintenanceSignup'
  s.version = '1.0.0'
  s.summary = 'Local iPhone registration field'
  s.license = { :type => 'Proprietary' }
  s.author = 'Mintenance'
  s.homepage = 'https://www.mintenance.co.uk'
  s.source = { :git => 'https://github.com/Mintenance-LTD/mintenance.git' }
  s.platform = :ios, '15.1'
  s.swift_version = '5.9'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
  s.source_files = '*.swift'
end
