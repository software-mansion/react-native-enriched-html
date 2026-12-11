package com.swmansion.enriched.common;

import android.net.Uri;
import com.facebook.common.memory.PooledByteBuffer;
import com.facebook.common.references.CloseableReference;
import com.facebook.datasource.DataSource;
import com.facebook.imagepipeline.backends.okhttp3.OkHttpNetworkFetcher;
import com.facebook.imagepipeline.core.ImagePipeline;
import com.facebook.imagepipeline.datasource.CloseableProducerToDataSourceAdapter;
import com.facebook.imagepipeline.listener.BaseRequestListener2;
import com.facebook.imagepipeline.producers.Producer;
import com.facebook.imagepipeline.producers.RemoveImageTransformMetaDataProducer;
import com.facebook.imagepipeline.producers.SettableProducerContext;
import com.facebook.imagepipeline.request.ImageRequest;
import com.facebook.imagepipeline.request.ImageRequestBuilder;
import com.facebook.react.modules.fresco.ReactOkHttpNetworkFetcher;
import com.facebook.react.modules.network.ForwardingCookieHandler;
import com.facebook.react.modules.network.OkHttpClientProvider;
import com.facebook.react.modules.network.ReactCookieJarContainer;
import java.io.File;
import okhttp3.Cache;
import okhttp3.JavaNetCookieJar;
import okhttp3.OkHttpClient;

final class InlineImagePipeline {
  private static final long CACHE_SIZE_BYTES = 10L * 1024 * 1024;
  private final ImagePipeline host;
  private final Producer<CloseableReference<PooledByteBuffer>> inlineDownloadProducer;
  private final BaseRequestListener2 listener = new BaseRequestListener2();

  InlineImagePipeline(ImagePipeline host) {
    this.host = host;
    // React Native's default fetcher sends no-store. Keep custom fetchers for auth and caching.
    if (host.getConfig().getNetworkFetcher().getClass() != ReactOkHttpNetworkFetcher.class) {
      inlineDownloadProducer = null;
      return;
    }
    OkHttpClient base = OkHttpClientProvider.createClient();
    OkHttpClient.Builder builder = base.newBuilder();
    if (base.cache() == null) {
      File directory =
          new File(host.getConfig().getContext().getCacheDir(), "enriched-inline-images");
      builder.cache(new Cache(directory, CACHE_SIZE_BYTES));
    }
    if (base.cookieJar() instanceof ReactCookieJarContainer) {
      builder.cookieJar(new JavaNetCookieJar(new ForwardingCookieHandler()));
    }
    OkHttpClient client = builder.build();
    OkHttpNetworkFetcher fetcher =
        new OkHttpNetworkFetcher(client, client.dispatcher().executorService(), false);
    inlineDownloadProducer =
        new RemoveImageTransformMetaDataProducer(
            host.getProducerSequenceFactory()
                .newCommonNetworkFetchToEncodedMemorySequence(fetcher));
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
