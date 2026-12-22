package swmansion.enriched.example

import android.os.Bundle
import com.facebook.react.ReactActivity
import com.facebook.react.ReactActivityDelegate
import com.facebook.react.defaults.DefaultNewArchitectureEntryPoint.fabricEnabled
import com.facebook.react.defaults.DefaultReactActivityDelegate

class MainActivity : ReactActivity() {

  /**
   * Returns the name of the main component registered from JavaScript. This is used to schedule
   * rendering of the component.
   */
  override fun getMainComponentName(): String = "EnrichedTextInputExample"

  /**
   * Returns the instance of the [ReactActivityDelegate]. We use [DefaultReactActivityDelegate]
   * which allows you to enable New Architecture with a single boolean flags [fabricEnabled]
   */
  override fun createReactActivityDelegate(): ReactActivityDelegate =
      object : DefaultReactActivityDelegate(this, mainComponentName, fabricEnabled) {
        // Forwards what the e2e tests ask for at launch to the JS app as initial props: Maestro
        // passes intent extras; Argent cannot, so it starts one of the activity aliases in
        // AndroidManifest.xml, named after the screen to open
        override fun getLaunchOptions(): Bundle =
            Bundle().apply {
              putBoolean(
                  "showScrollOffset",
                  intent?.getBooleanExtra("showScrollOffset", false) ?: false,
              )
              intent
                  ?.component
                  ?.className
                  ?.substringAfter(".screen.", "")
                  ?.takeIf { it.isNotEmpty() }
                  ?.let { putString("initialScreen", it) }
            }
      }
}
