package com.swmansion.enriched

import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider
import com.facebook.react.uimanager.ViewManager
import com.swmansion.enriched.common.InlineImageCacheModule
import com.swmansion.enriched.common.ResourceManager
import com.swmansion.enriched.text.EnrichedTextViewManager
import com.swmansion.enriched.textinput.EnrichedTextInputViewManager
import java.util.ArrayList

class ReactNativeEnrichedPackage : BaseReactPackage() {
  override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> {
    ResourceManager.init(reactContext.applicationContext)
    val viewManagers: MutableList<ViewManager<*, *>> = ArrayList()
    viewManagers.add(EnrichedTextInputViewManager())
    viewManagers.add(EnrichedTextViewManager())
    return viewManagers
  }

  override fun getModule(
    name: String,
    reactContext: ReactApplicationContext,
  ): NativeModule? = if (name == InlineImageCacheModule.NAME) InlineImageCacheModule(reactContext) else null

  override fun getReactModuleInfoProvider() =
    ReactModuleInfoProvider {
      val name = InlineImageCacheModule.NAME
      mapOf(
        name to
          ReactModuleInfo(
            name = name,
            className = InlineImageCacheModule::class.java.name,
            canOverrideExistingModule = false,
            needsEagerInit = true,
            isCxxModule = false,
            isTurboModule = true,
          ),
      )
    }
}
