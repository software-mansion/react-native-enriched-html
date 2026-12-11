package com.swmansion.enriched.common;

import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.bridge.ReactContextBaseJavaModule;
import com.facebook.react.modules.common.ModuleDataCleaner;
import com.facebook.react.turbomodule.core.interfaces.TurboModule;

public final class InlineImageCacheModule extends ReactContextBaseJavaModule
    implements ModuleDataCleaner.Cleanable, TurboModule {
  public static final String NAME = "EnrichedInlineImageCache";

  public InlineImageCacheModule(ReactApplicationContext context) {
    super(context);
  }

  @Override
  public String getName() {
    return NAME;
  }

  @Override
  public void clearSensitiveData() {
    InlineImagePipeline.clearSensitiveData(getReactApplicationContext());
  }
}
