package com.swmansion.enriched.common;

import android.content.Context;
import android.net.Uri;
import android.util.Log;
import com.facebook.common.memory.PooledByteBuffer;
import com.facebook.common.references.CloseableReference;
import com.facebook.datasource.DataSource;
import com.facebook.drawee.backends.pipeline.Fresco;
import com.facebook.imagepipeline.backends.okhttp3.OkHttpNetworkFetcher;
import com.facebook.imagepipeline.core.ImagePipeline;
import com.facebook.imagepipeline.datasource.CloseableProducerToDataSourceAdapter;
import com.facebook.imagepipeline.listener.BaseRequestListener2;
import com.facebook.imagepipeline.producers.NetworkFetcher;
import com.facebook.imagepipeline.producers.Producer;
import com.facebook.imagepipeline.producers.RemoveImageTransformMetaDataProducer;
import com.facebook.imagepipeline.producers.SettableProducerContext;
import com.facebook.imagepipeline.request.ImageRequest;
import com.facebook.imagepipeline.request.ImageRequestBuilder;
import com.facebook.react.modules.fresco.ReactOkHttpNetworkFetcher;
import java.io.File;
import java.io.IOException;
import java.lang.reflect.Field;
import okhttp3.Cache;
import okhttp3.Call;
import okhttp3.OkHttpClient;

final class InlineImagePipeline {
  private static final long CACHE_SIZE_BYTES = 10L * 1024 * 1024;
  private static Cache inlineCache;
  private final ImagePipeline host;
  private final Producer<CloseableReference<PooledByteBuffer>> inlineDownloadProducer;
  private final BaseRequestListener2 listener = new BaseRequestListener2();

  InlineImagePipeline(ImagePipeline host) {
    this.host = host;
    OkHttpClient base = getHostClient(host);
    if (base == null) {
      inlineDownloadProducer = null;
      return;
    }
    OkHttpClient.Builder builder = base.newBuilder();
    if (base.cache() == null) {
      builder.cache(getInlineCache(host.getConfig().getContext()));
    }
    OkHttpClient client = builder.build();
    OkHttpNetworkFetcher fetcher =
        new OkHttpNetworkFetcher(
            request ->
                client.newCall(request.newBuilder().tag(InlineImagePipeline.class, this).build()),
            client.dispatcher().executorService(),
            false);
    inlineDownloadProducer =
        new RemoveImageTransformMetaDataProducer(
            host.getProducerSequenceFactory()
                .newCommonNetworkFetchToEncodedMemorySequence(fetcher));
  }

  private static OkHttpClient getHostClient(ImagePipeline host) {
    NetworkFetcher<?> fetcher = host.getConfig().getNetworkFetcher();
    if (fetcher.getClass() != ReactOkHttpNetworkFetcher.class) {
      return null;
    }
    // Fresco does not expose the client. If the field changes, use the host fetcher as-is.
    try {
      Field field = OkHttpNetworkFetcher.class.getDeclaredField("callFactory");
      field.setAccessible(true);
      Object factory = field.get(fetcher);
      return factory instanceof OkHttpClient ? (OkHttpClient) factory : null;
    } catch (ReflectiveOperationException | SecurityException e) {
      Log.w("InlineImagePipeline", "Cannot access the Fresco client", e);
      return null;
    }
  }

  private static synchronized Cache getInlineCache(Context context) {
    if (inlineCache == null) {
      File directory = new File(context.getCacheDir(), "enriched-inline-images");
      inlineCache = new Cache(directory, CACHE_SIZE_BYTES);
    }
    return inlineCache;
  }

  static void clearSensitiveData(Context context) {
    OkHttpClient host =
        Fresco.hasBeenInitialized() ? getHostClient(Fresco.getImagePipeline()) : null;
    if (host != null) {
      for (Call call : host.dispatcher().queuedCalls()) {
        if (call.request().tag(InlineImagePipeline.class) != null) call.cancel();
      }
      for (Call call : host.dispatcher().runningCalls()) {
        if (call.request().tag(InlineImagePipeline.class) != null) call.cancel();
      }
      evict(host.cache());
    }
    evict(getInlineCache(context));
  }

  private static void evict(Cache cache) {
    if (cache == null) return;
    try {
      cache.evictAll();
    } catch (IOException e) {
      Log.e("InlineImagePipeline", "Cannot clear the image cache", e);
    }
  }

  DataSource<CloseableReference<PooledByteBuffer>> fetch(String uri) {
    // Only the HTTP cache sees response directives, validators and Vary headers.
    ImageRequest request =
        ImageRequestBuilder.newBuilderWithSource(Uri.parse(uri))
            .disableDiskCache()
            .disableMemoryCache()
            .build();
    if (inlineDownloadProducer == null) {
      return host.fetchEncodedImage(request, null);
    }
    SettableProducerContext context =
        new SettableProducerContext(
            request,
            host.generateUniqueFutureId(),
            listener,
            null,
            ImageRequest.RequestLevel.FULL_FETCH,
            false,
            false,
            request.getPriority(),
            host.getConfig());
    return CloseableProducerToDataSourceAdapter.create(inlineDownloadProducer, context, listener);
  }
}
