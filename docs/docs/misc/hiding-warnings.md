---
sidebar_position: 6
---

# Hiding warnings

React Native Enriched HTML uses the `[EnrichedHTML]` prefix for warnings.
You can use this prefix to hide the library's warnings without hiding other warnings.

## iOS and Android

To hide these warnings in [LogBox](https://reactnative.dev/docs/debugging#console-errors-and-warnings),
add this code to your app's entry file.

```js
import { LogBox } from 'react-native';

LogBox.ignoreLogs(['[EnrichedHTML]']);
```

LogBox does not change the native logs.

## Web

In the Chrome DevTools **Console**, enter `-[EnrichedHTML]` in the **Filter** box.
Clear the filter to show the warnings again.
