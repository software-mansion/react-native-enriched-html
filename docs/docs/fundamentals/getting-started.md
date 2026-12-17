---
slug: /
sidebar_position: 1
---

import Tabs from '@theme/Tabs';
import TabItem from '@theme/TabItem';

# Getting started

The goal of the _Fundamentals_ section is to get you from an empty project to a
working rich text editor and to give you the mental model you need to build on
your own. Let's dive in.

## What is React Native Enriched HTML?

React Native Enriched HTML is a rich text solution for React Native built by
[Software Mansion](https://swmansion.com/). It supports iOS, Android and Web.

It ships two fully native components: `EnrichedTextInput`, a rich text editor
that styles text live as you type, and `EnrichedText`, a read-only display component that
renders the input's output. Both speak HTML - the input
produces it, the display consumes it.

Not only does this library allow you to apply basic rich text styles you know well,
like _bold_ or _italic_, but also provides more powerful tools like _mentions_, something
you will learn more about in the next chapters.

## Prerequisites

The library works only with the
[React Native New Architecture (Fabric)](https://reactnative.dev/architecture/landing-page).
It's enabled by default on recent React Native versions; if your app still runs
the old architecture you'll need to switch before installing.

For the exact React Native versions we support, see
[Compatibility](/misc/compatibility).

## Installation

### Bare React Native

Install the package:

<Tabs groupId="package-managers">
  <TabItem value="npm" label="NPM">
    ```bash
    npm install react-native-enriched-html
    ```
  </TabItem>

  <TabItem value="yarn" label="YARN">
    ```bash
    yarn add react-native-enriched-html
    ```
  </TabItem>
</Tabs>

The library contains native code, so rebuild your app after installing. On iOS,
install the pods first:

```sh
cd ios && pod install
```

### Expo

Install with the Expo CLI so the correct version is picked for your SDK:

```sh
npx expo install react-native-enriched-html
```

Then regenerate the native projects:

```sh
npx expo prebuild
```

:::note

The library needs native code, so it won't run in Expo Go. Use a
[development build](https://docs.expo.dev/develop/development-builds/introduction/)
instead.

:::

### Web

Install the package:

<Tabs groupId="package-managers">
  <TabItem value="npm" label="NPM">
    ```bash
    npm install react-native-enriched-html
    ```
  </TabItem>

  <TabItem value="yarn" label="YARN">
    ```bash
    yarn add react-native-enriched-html
    ```
  </TabItem>
</Tabs>

The web version should work right out of the box. Check the details in the Web Support section. 

## Nightly builds

To try features before they land in a stable release, install the nightly
build:

<Tabs groupId="package-managers">
  <TabItem value="npm" label="NPM">
    ```bash
    npm install react-native-enriched-html@nightly
    ```
  </TabItem>

  <TabItem value="yarn" label="YARN">
    ```bash
    yarn add react-native-enriched-html@nightly
    ```
  </TabItem>
</Tabs>

Nightlies are published to npm automatically and may contain breaking changes.

## Hiding warnings

### iOS and Android

Add this code to your app's entry file to hide
`[EnrichedHTML]` warnings in [LogBox](https://reactnative.dev/docs/debugging#console-errors-and-warnings).

```js
import { LogBox } from 'react-native';

LogBox.ignoreLogs(['[EnrichedHTML]']);
```

LogBox does not change the native logs.

<details>
<summary>Native warnings</summary>

In development, Android warns once per missing font family per React context.
On iOS, the app warns once per family until React reloads.

If `linkRegex` fails to compile, the editor warns you and uses the default pattern.

React Native DevTools may omit these warnings.

- **Metro** — If your CLI supports the deprecated `--client-logs` flag, use it to see forwarded warnings.
- **Android** — Check logcat for release warnings and exception stack traces.
- **iOS** — Check the Xcode console for errors when parsing mention attributes.

</details>

### Web

In the Chrome DevTools **Console**, enter `-[EnrichedHTML]` in the **Filter** box.
Clear the filter to show the warnings again.

---

You're set up. Next, let's [build your first editor](/fundamentals/your-first-editor).
