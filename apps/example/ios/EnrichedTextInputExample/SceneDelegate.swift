import React
import React_RCTAppDelegate
import ReactAppDependencyProvider
import UIKit

class SceneDelegate: RCTDefaultReactNativeFactoryDelegate, UIWindowSceneDelegate {
  var window: UIWindow?
  var reactNativeFactory: RCTReactNativeFactory?

  func scene(
    _ scene: UIScene,
    willConnectTo session: UISceneSession,
    options connectionOptions: UIScene.ConnectionOptions
  ) {
    guard let windowScene = scene as? UIWindowScene else {
      return
    }

    dependencyProvider = RCTAppDependencyProvider()
    reactNativeFactory = RCTReactNativeFactory(delegate: self)
    window = UIWindow(windowScene: windowScene)

    #if DEBUG
    let devMenuConfiguration = RCTDevMenuConfiguration(
      devMenuEnabled: true,
      shakeGestureEnabled: true,
      keyboardShortcutsEnabled: true
    )
    reactNativeFactory?.devMenuConfiguration = devMenuConfiguration
    #endif

    // Forwards the e2e tests' launch arguments to the JS app as initial props.
    // They are plain `key value` process arguments (no leading `-`), as Maestro
    // passes them, so they don't end up in UserDefaults.
    let arguments = ProcessInfo.processInfo.arguments
    let pairs = zip(arguments, arguments.dropFirst())
    var initialProperties: [AnyHashable: Any] = [
      "showScrollOffset": pairs.contains { $0 == "showScrollOffset" && $1 == "true" }
    ]
    if let screen = pairs.first(where: { $0.0 == "initialScreen" })?.1 {
      initialProperties["initialScreen"] = screen
    }

    reactNativeFactory?.startReactNative(
      withModuleName: "EnrichedTextInputExample",
      in: window,
      initialProperties: initialProperties,
      connectionOptions: connectionOptions
    )


  }

  func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
    RCTLinkingManager.scene(scene, openURLContexts: URLContexts)
  }

  func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
    RCTLinkingManager.scene(scene, continue: userActivity)
  }

  override func bundleURL() -> URL? {
    #if DEBUG
    RCTBundleURLProvider.sharedSettings().jsBundleURL(forBundleRoot: "index")
    #else
    Bundle.main.url(forResource: "main", withExtension: "jsbundle")
    #endif
  }
}
