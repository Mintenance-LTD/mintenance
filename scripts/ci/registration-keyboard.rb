# Build a standalone simulator-only UI test without modifying the Expo project.
require 'xcodeproj'
require 'fileutils'

abort 'Only run on a disposable hosted staging simulator' unless
  ENV['RUNNER_ENVIRONMENT'] == 'github-hosted' &&
  ENV['EXPO_PUBLIC_ENVIRONMENT'] == 'staging' && ENV['MINTENANCE_AGENCY_DEVICE_QA'] == '1'

dir = File.join(ENV.fetch('RUNNER_TEMP'), 'KeyboardProbe')
FileUtils.mkdir_p(dir)
Dir.chdir(dir) do
  FileUtils.cp(File.join(__dir__, 'RegistrationKeyboard.swift'), '.')
  project = Xcodeproj::Project.new('KeyboardProbe.xcodeproj')
  host = project.new_target(:application, 'ProbeHost', :ios, '16.0')
  suite = project.new_target(:ui_test_bundle, 'KeyboardTests', :ios, '16.0')
  File.write('Host.swift', "import UIKit\n@main class Host: UIResponder, UIApplicationDelegate {}\n")
  host.add_file_references([project.main_group.new_file('Host.swift')])
  suite.add_file_references([project.main_group.new_file('RegistrationKeyboard.swift')])
  suite.add_dependency(host)
  [host, suite].each do |target|
    target.build_configurations.each do |config|
      settings = config.build_settings
      settings['PRODUCT_BUNDLE_IDENTIFIER'] = "com.mintenance.qa.#{target.name}"
      settings['GENERATE_INFOPLIST_FILE'] = 'YES'
      settings['SWIFT_VERSION'] = '5.0'
      settings['TEST_TARGET_NAME'] = host.name if target == suite
    end
  end
  project.save
  scheme = Xcodeproj::XCScheme.new
  scheme.configure_with_targets(host, suite)
  scheme.save_as(project.path, 'KeyboardProbe', true)
end
