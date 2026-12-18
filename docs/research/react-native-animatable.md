# How react-native-animatable 1.4.0 works and what to reproduce

> **Status.** This research describes `src/animations.ts` as it was before
> the port. The gaps it lists are now closed: see the animations section of
> the README for the current behavior.

Research date: 2026-12-18.

## Summary

- animatable is a thin layer over React Native's `Animated`. A definition is compiled into one `{inputRange, outputRange}` pair per style property, and a single `Animated.Value` running 0 to 1 is mapped through `interpolate` for each property. That is the same model our engine already uses. [S]
- Three things the brief asked about do not exist in the source: there is no per-keyframe easing, missing keyframe values are not filled in, and nothing decides, restricts or falls back on `useNativeDriver`. [S]
- The engine differs from ours in ways users will see: the default easing is CSS `ease` (ours is cubic in/out for presets and RN's `Easing.ease`, which is a different curve, for custom ones). Properties are left sparse and extrapolated instead of filled. String easing names, the `style` key, `transform: [...]` keyframes, six more transforms (`rotateX`, `rotateY`, `rotateZ`, `skewX`, `skewY`, `perspective`) and any non-transform style are accepted. Transform order follows the definition instead of a fixed list.
- We ship 22 of the 62 built-in names. Three of our 22 (`zoomIn`, `zoomOut`, `bounceOut`) have different keyframes from animatable's.
- Recommended: port the compiler semantics, the 62 definitions and the 29-entry easing table (data, about 800 lines, MIT). Keep our runner (reversible progress, native driver, live window size). Do not port the component, the transition machinery or the global registry as they are. Several of their behaviours are bugs.
- Last release and last commit are both 2023-10-26. The previous release was 2019-10-13.

## Sources and conventions

| Source                                             | Revision                                                                                                        | Local path used                                                    |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `oblador/react-native-animatable`                  | `dfd7413734eb693358defcac536b0b32e9dc0b8c` (the `Release 1.4.0` commit, tag `v1.4.0`, also the tip of `master`) | `/private/tmp/claude-502/s/512981364845/scratchpad/animatable-src` |
| `react-native-modal/react-native-modal` (upstream) | `3e413c4c3e774697caebe202e7be5856b62444bf` (2025-04-05, package version `14.0.0-rc.1`)                          | `/private/tmp/claude-502/s/512981364845/scratchpad/upstream`       |
| React Native                                       | `0.88.2`, as installed in this repo's `node_modules`                                                            | `node_modules/react-native`                                        |
| Ours                                               | working tree on `main`                                                                                          | `src/animations.ts`, `src/Modal.tsx`, `src/types.ts`               |

File references without a prefix are in animatable (`createAnimation.js:41` means line 41 at the commit above). `upstream/` and `ours/` prefixes mark the other two. `RN/` marks React Native 0.88.2.

Every statement is tagged:

- **[S]** read directly in the cited source.
- **[I]** an inference from that source: what the code must do, not something observed running. Nothing in this document was executed.
- **[R]** reported in an issue by a user. The cause is not established unless a separate [S] or [I] says so.

## 1. How a definition is compiled

`createAnimation(definition)` is 78 lines (`createAnimation.js`).

**Keyframe positions.** [S] Every key of the definition goes through `parsePosition` (`createAnimation.js:11-23`): `from` is 0, `to` is 1, anything else is `parseFloat`. A result that is `NaN`, below 0 or above 1 becomes `null` and is dropped (`:33`). So `easing` and `style` are dropped from the position list for free, and so is a key such as `'50%'` (parses to 50). Positions are sorted ascending (`:34`). Fewer than two positions throws `Animation definitions must have at least two values.` (`:36-38`).

**Looking a keyframe up.** [S] For each position the keyframe is `definition[position]`, falling back to `definition.from` at 0 and `definition.to` at 1 (`:50-57`). A position with no keyframe throws `Missing animation keyframe, this should not happen` (`:58-60`).

- [I] A key that parses to a number but is not that number's canonical string, such as `'0.50'`, gives position `0.5`, and `definition[0.5]` is undefined, so it throws.
- [I] If a definition has both `from` and `0`, position 0 is listed twice and `definition[0]` is used both times. `from` is ignored and each property gets a duplicated point at 0.

**Keyframes become interpolations.** [S] Each keyframe is flattened (see below), then for each of its keys the compiled object gets `compiled[key] = {inputRange: [], outputRange: []}` on first sight, and the position and value are pushed (`:62-72`). The result is one independent range pair per property.

**Missing keyframe values are not filled.** [S] A property only gets a point at the positions where it appears. There is no default, no hold and no identity value in this path. `getDefaultStyleValue.js` exists but is only used by transitions (section 4).

- [S] `bounceIn` has opacity at 0, 0.6 and 1 but scale at all six positions (`definitions/bouncing-entrances.js:1-23`), so opacity compiles to `inputRange [0, 0.6, 1]`.
- [S] `zoomInDown` has opacity at 0 and 0.6 only (`definitions/zooming-entrances.js:7-20`), so its range is `[0, 0.6] -> [0, 1]`.
- [S] `Animated.Value.interpolate` extrapolates with `extend` on both sides by default (`RN/Libraries/Animated/nodes/AnimatedInterpolation.js:57,64`).
- [I] So outside its own keyframes a property continues on the slope of its nearest segment. `zoomInDown`'s opacity is 1.67 at the end. A custom `{0.5: {scale: 1.2}, 1: {scale: 1}}` starts at scale 1.4.
- [S] RN requires at least two points per range (`AnimatedInterpolation.js:326,337`). [I] A property that appears in exactly one keyframe therefore throws when the style is built.

**Easing.** [S] Only the top-level `definition.easing` is read, and it is copied through untouched (`createAnimation.js:41-43`). It may be a name or a function. The name is resolved later, when the animation starts (section 2).

**There is no per-keyframe easing.** [S] Nothing reads an `easing` inside a keyframe. [I] Such a key is treated as a style property by the loop at `:63-71`:

- If the definition also has a top-level `easing`, `compiled.easing` is already a string or function, `'easing' in compiled` is true, and `compiled.easing.inputRange.push` throws a `TypeError`.
- If it does not, `compiled.easing` becomes a `{inputRange, outputRange}` object. `makeInterpolatedStyle` skips the key (`createAnimatableComponent.js:90`), but `startAnimation` picks the object up as the easing (`:395`) and hands it to `Animated.timing`, which will call it as a function and fail.

The typings agree: `CustomAnimation` declares `from`, `to`, `style`, `easing` and numeric keys only (`typings/react-native-animatable.d.ts:189-195`).

**The `style` key.** [S] Copied through untouched (`createAnimation.js:44-46`). When the animated style is built, its contents are merged in as static values with `Object.assign` (`createAnimatableComponent.js:88-89`), then the whole object goes through `wrapStyleTransforms`. So `style: {backfaceVisibility: 'visible', perspective: 400}` yields a static top-level `backfaceVisibility` and a static `{perspective: 400}` transform entry.

**Flattening.** [S] `flattenStyle` (`flattenStyle.js:3-13`) runs `StyleSheet.flatten`, then hoists each entry of a `transform` array to a top-level key and deletes `transform`. A keyframe may therefore be written either as `{translateY: 100}` or as `{transform: [{translateY: 100}]}`.

**Wrapping.** [S] `wrapStyleTransforms` (`wrapStyleTransforms.js:2-33`) moves these twelve keys into a `transform` array, in the iteration order of the object: `perspective`, `rotate`, `rotateX`, `rotateY`, `rotateZ`, `scale`, `scaleX`, `scaleY`, `skewX`, `skewY`, `translateX`, `translateY`. Everything else stays a top-level style. `translate`, `matrix` and `scaleZ` are not in the list.

**Transform order.** [S] `compiled` gets `easing` and `style` first, then properties in order of first appearance across the sorted keyframes. `makeInterpolatedStyle` iterates in that order (`createAnimatableComponent.js:85-95`). [I] So:

- the `style` key's `perspective` is always the first transform.
- `zoomInDown` produces `[{scale}, {translateY}]` because `scale` is written before the translation in its keyframes, which makes the translation happen in scaled space.
- `lightSpeedIn` produces `[{translateX}, {skewX}]`.

Order matters for these, and it comes from how each definition happens to be written.

**Cache.** [S] Results are cached under `JSON.stringify(definition)` (`createAnimation.js:25-31,75`). [I] `JSON.stringify` omits functions, so two definitions that differ only in an easing function share a key and the second gets the first one's compiled result, easing included.

## 2. How an animation runs

All in `createAnimatableComponent.js`.

**Model.** [S] The component wraps `Animated.createAnimatedComponent(WrappedComponent)` (`:130`). The constructor creates one `Animated.Value` at the animation's origin (`:197-199`), which is 0 for `direction: 'normal'`. `makeInterpolatedStyle` calls `animationValue.interpolate(range)` once per property (`:85-95`) and the result is stored in state as `animationStyle`. Render applies `[style, animationStyle, wrapStyleTransforms(transitionStyle)]` (`:597-601`).

- [I] Because `animationStyle` comes after the user's `style` and carries its own `transform` array, the user's `transform` is replaced, not merged, whenever the current animation has any transform property.
- [S] `animationStyle` is only replaced by the next `setAnimation` or cleared by `stopAnimation` (`:357-389`). [I] The last animation's style, including its static `style` key, stays applied after the animation ends.

**`animate(animation, duration, iterationDelay)`.** [S] Returns a promise. It calls `setAnimation`, which compiles or looks up the animation and does a `setState` with a new interpolated style built on the same `Animated.Value`. In the `setState` callback it calls `startAnimation(duration, 0, iterationDelay, resolve)` (`:357-377`).

**`startAnimation`.** [S] (`:391-441`)

- Calls `animationValue.setValue(fromValue)` first (`:399`). Every run starts from the origin. There is no continuation from the current position.
- Easing is `this.props.easing || compiledAnimation.easing || 'ease'` (`:395`). A string is looked up in the table (`:401-403`). A function is used as is.
- When running backwards the easing is wrapped in `Easing.out` (`:405-411`).
- Duration is `duration || this.props.duration || 1000` (`:419`). [I] Zero is falsy, so a duration of 0 runs for 1000 ms (also reported as issue #116).
- Runs `Animated.timing(animationValue, {toValue, easing, isInteraction, duration, useNativeDriver, delay})` (`:412-424`).

**What the promise resolves with.** [S] `resolve` is the `callback`, called with the `endState` that `Animated.timing(...).start` passes to its end callback (`:424,437-439`), which is `{finished: boolean}`. The promise never rejects from the animation itself.

- [I] An interrupted run resolves with `{finished: false}`. It does not reject. Upstream's `.then()` does not look at `finished` (`upstream/src/modal.tsx:572-585,621-648`).
- [I] `getCompiledAnimation` throws inside the promise executor for an unknown name, so that case does reject.

**Timing props.** [S]

| Prop             | Default                | How it works                                                                                                                                                                                                |
| ---------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `duration`       | `undefined`, then 1000 | See above. An argument to `animate()` wins over the prop.                                                                                                                                                   |
| `delay`          | 0 (`:178`)             | A `setTimeout` before the first start, declarative mount path only (`:301-318`). `animate()` has no delay parameter.                                                                                        |
| `direction`      | `'normal'`             | `getAnimationTarget` and `getAnimationOrigin` (`:55-72`): `normal` 0 to 1, `reverse` 1 to 0, `alternate` and `alternate-reverse` flip on each iteration.                                                    |
| `iterationCount` | 1                      | The end callback increments a counter and calls `startAnimation` again while `endState.finished`, the `animation` prop is still set and the count is not reached, or forever for `'infinite'` (`:424-440`). |
| `iterationDelay` | 0                      | Passed as `Animated.timing`'s `delay`, for iterations after the first only (`:421`). The "after the first only" part is new in 1.4.0 (commit `94c7aa0`).                                                    |
| `isInteraction`  | `iterationCount <= 1`  | Passed to `Animated.timing` (`:415-418`).                                                                                                                                                                   |

**`useNativeDriver`.** [S] It is a boolean prop defaulting to `false` (`:172,190`), read in `startAnimation` (`:393`) and in the transition helpers (`:526,560`), and passed straight to `Animated.timing` or `Animated.spring`. There is no list of refused properties, no check and no fallback anywhere in animatable. The README says only that the native driver "cannot handle all types of styling" (`README.md:70`). Whatever happens with an unsupported property is React Native's behaviour:

- [S] In RN 0.88.2 the JS side reports `Style property 'X' is not supported by native animated module` through `console.error` (`RN/src/private/animated/NativeAnimatedValidation.js:34-42`).
- [S] The RN 0.88.2 allowlist for styles is `opacity`, `transform`, the colour and border radius properties, `elevation`, `zIndex`, `filter`, `shadowOpacity`, `shadowRadius` (`RN/Libraries/Animated/NativeAnimatedAllowlist.js:21-62`). Layout properties are behind a feature flag (`:63-118`). For transforms it is `translateX`, `translateY`, `scale`, `scaleX`, `scaleY`, `rotate`, `rotateX`, `rotateY`, `rotateZ`, `perspective`, `skewX`, `skewY` (`:121-137`).
- [S] The same twelve transforms are in RN 0.74.0, our peer floor (`Libraries/Animated/NativeAnimatedHelper.js:418-432` at tag `v0.74.0`, read through the GitHub API). The style list was not checked at 0.74.
- [I] Every property used by the 62 built-ins is a transform in that list or `opacity`. The only other thing they set is the static `backfaceVisibility` in the four flips.

**How upstream used this.** [S] Content: `contentRef.animate(this.animationIn, this.props.animationInTiming)` and the same for out (`upstream/src/modal.tsx:572-573,621-622`), on an `animatable.View` given `useNativeDriver={useNativeDriver}` and `{...containerProps}` (`:766-773`). Upstream's own `useNativeDriver` default is `false` (`:70`). No `easing` is passed.

- [I] So every content animation in upstream used the definition's easing, or `ease` when it had none.
- [I] `containerProps` is whatever the modal did not consume, so from untyped JavaScript a caller could reach animatable's own props (`easing`, `direction`, `iterationCount`, `onAnimationEnd` and so on) through the modal. The types did not offer this.

## 3. The registry

`registry.js`, 24 lines. [S]

- A module-level plain object (`:3`).
- `registerAnimation(name, animation)` stores the value as given (`:5-7`). It expects an already compiled animation. It does not compile.
- `getAnimationByName(name)` is a property read (`:9-11`) and returns `undefined` for an unknown name.
- `initializeRegistryWithDefinitions(definitions)` compiles each entry with `createAnimation` and registers it (`:17-23`). `index.js:10` calls it at import with all built-ins.
- `getAnimationNames()` lists the keys (`:13-15`). Each component instance uses it in its constructor to add a method per registered name, `this[name] = this.animate.bind(this, name)` (`createAnimatableComponent.js:226-231`).

**Unknown name.** [S] `getCompiledAnimation` throws `No animation registred by the name of ${animation}` (`createAnimatableComponent.js:74-83`, with the typo as in the source). A non-string is passed to `createAnimation` instead, so an object definition never needs registering.

**How upstream used it.** [S]

- At import it re-registers the eight slides with the window's height or width as the distance (`upstream/src/utils.ts:6-23`, called from `upstream/src/modal.tsx:42`). The size is read once, at module scope (`utils.ts:6`).
- For an object passed as `animationIn` or `animationOut` it registers the compiled definition under `JSON.stringify(definition)` and passes that string as the name (`utils.ts:40-79`).

[I] Consequences of the registry being one global object:

- Upstream's slide override changes `slideInUp` and the other seven for every `Animatable.View` in the host app, not just the modal.
- An app that called animatable's `registerAnimation('myAnim', ...)` itself could pass `animationIn="myAnim"` to upstream and it worked, because it is the same registry.
- Each distinct custom definition adds a permanent entry, and every animatable component created afterwards gets a bound method named after the JSON string.
- The name collides for definitions that differ only by an easing function, same as the cache key in section 1.

## 4. `transitionTo` and `transition`

[S] Transitions animate from one style value to another without keyframes. State holds, per property, an `Animated.Value` (`transitionValues`), the style entry using it (`transitionStyle`) and the value last transitioned to (`currentTransitionValues`) (`createAnimatableComponent.js:209-216,234-262`).

**Intended design, from the source.** [S] Two paths:

- A plain numeric property animates its own `Animated.Value` directly to the new number (`:514-530`).
- A property in `INTERPOLATION_STYLE_PROPERTIES` (`rotate*`, `skew*`, `transformMatrix`, and the colour properties, `:12-34`), or any non-numeric value, uses a 0 to 1 value interpolated over `outputRange: [fromValue, toValue]` (`:462-469`). Colours and strings such as `'45deg'` are therefore interpolated by `Animated` itself. `width` and `height` get `extrapolateLeft: 'clamp'` (`:36,471-477`).

**What the code does.** [S] Both `transition` and `transitionTo` compute `needsInterpolation` as `INTERPOLATION_STYLE_PROPERTIES.indexOf(property) !== -1 || typeof value !== 'number'` (`:457-459,507-509`). No `value` is declared in either scope. The variables there are `fromValue` and `toValue`. [I] `typeof` of an undeclared name is `'undefined'`, so `needsInterpolation` is always true and the direct numeric path is dead code. Every `transitionTo` call goes through `transition`: `setValue(0)`, a new `interpolate`, a `setState`, then an animation to 1.

**Starting values.** [S] `transitionTo` takes the starting value from `currentTransitionValues[property]`, falling back to the `style` prop and then to `getDefaultStyleValue` (`:532-541`, `getStyleValues.js`, `getDefaultStyleValue.js:14-47`). The defaults are `rgba(0,0,0,0)` for `backgroundColor`, `rgba(0,0,0,1)` for other colours, `'0deg'` for rotate and skew, 1 for opacity and scale, 14 for `fontSize`, the shorthand for margin and padding sides, and 0 otherwise.

[S] `currentTransitionValues[property]` is set to the target as soon as a transition starts (`:468`). [I] A transition that interrupts another one starts from the previous target, not from where the view currently is, so the value jumps.

**Timing or spring.** [S] `transitionToValue` uses `Animated.timing` with easing `ease` and duration 1000 by default when any of duration, easing or delay is truthy, and `Animated.spring` with default settings otherwise (`:97-123`). `onTransitionBegin` fires from a `setTimeout(…, delay)`, `onTransitionEnd` from the animation's end callback. There is no promise.

**Declarative form.** [S] With the `transition` prop set, every prop update calls `transitionTo` with the listed keys' values from the new `style` (`:332-334`). Combining `animation` and `transition` throws in render (`:570-572`).

**How upstream used it.** [S] Only for the backdrop's opacity: with a duration on open, close and when `backdropOpacity` changes (`upstream/src/modal.tsx:247-250,554-557,595-598`), and with no duration on every swipe move and on swipe cancel (`:349-351,409-411`). [I] The swipe calls therefore start a spring and a `setState` per move event.

## 5. Built-in definitions

[S] 62 definitions in 11 files under `definitions/` (counted with `grep -c "export const"`), re-exported by `definitions/index.js`. A definition with no `easing` gets `ease` at run time (section 2).

| File                    | Names                                                                                                                              | Properties                                                                                                                                                                                                                                              | Declared easing                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `sliding-entrances.js`  | `slideInDown`, `slideInUp`, `slideInLeft`, `slideInRight`                                                                          | `translateY` or `translateX`                                                                                                                                                                                                                            | none                                                                        |
| `sliding-exits.js`      | `slideOutDown`, `slideOutUp`, `slideOutLeft`, `slideOutRight`                                                                      | `translateY` or `translateX`                                                                                                                                                                                                                            | none                                                                        |
| `fading-entrances.js`   | `fadeIn`, `fadeInDown`, `fadeInUp`, `fadeInLeft`, `fadeInRight`, `fadeInDownBig`, `fadeInUpBig`, `fadeInLeftBig`, `fadeInRightBig` | `opacity`, plus one translate (100, or 500 for `Big`)                                                                                                                                                                                                   | none                                                                        |
| `fading-exits.js`       | `fadeOut` and the same eight directions                                                                                            | `opacity`, plus one translate (100 or 500)                                                                                                                                                                                                              | none                                                                        |
| `zooming-entrances.js`  | `zoomIn`, `zoomInDown`, `zoomInUp`, `zoomInLeft`, `zoomInRight`                                                                    | `opacity`, `scale`, plus one translate for the directional ones                                                                                                                                                                                         | `zoomIn`: none. Directional: `Easing.bezier(0.175, 0.885, 0.32, 1)` (`:6`)  |
| `zooming-exits.js`      | `zoomOut`, `zoomOutDown`, `zoomOutUp`, `zoomOutLeft`, `zoomOutRight`                                                               | same                                                                                                                                                                                                                                                    | `zoomOut`: none. Directional: `Easing.bezier(0.175, 0.885, 0.32, 1)` (`:6`) |
| `bouncing-entrances.js` | `bounceIn`, `bounceInUp`, `bounceInDown`, `bounceInRight`, `bounceInLeft`                                                          | `opacity`, `scale` (`bounceIn`) or one translate (800 vertical, 600 horizontal)                                                                                                                                                                         | none                                                                        |
| `bouncing-exits.js`     | `bounceOut`, `bounceOutUp`, `bounceOutDown`, `bounceOutRight`, `bounceOutLeft`                                                     | `opacity`, `scale` or one translate                                                                                                                                                                                                                     | none                                                                        |
| `flippers.js`           | `flipInX`, `flipInY`, `flipOutX`, `flipOutY`                                                                                       | `opacity`, `rotateX` or `rotateY`. Static `style: {backfaceVisibility: 'visible', perspective: 400}`                                                                                                                                                    | `flipInX`, `flipInY`: `'ease-in'`. `flipOutX`, `flipOutY`: none             |
| `lightspeed.js`         | `lightSpeedIn`, `lightSpeedOut`                                                                                                    | `opacity`, `translateX`, `skewX`                                                                                                                                                                                                                        | `'ease-out'` and `'ease-in'`                                                |
| `attention-seekers.js`  | `bounce`, `flash`, `jello`, `pulse`, `rotate`, `shake`, `swing`, `rubberBand`, `tada`, `wobble`                                    | `translateY` (`bounce`), `opacity` (`flash`), `skewX` + `skewY` (`jello`), `scale` (`pulse`), `rotate` (`rotate`, `swing`), `translateX` (`shake`), `scaleX` + `scaleY` (`rubberBand`), `scale` + `rotate` (`tada`), `translateX` + `rotate` (`wobble`) | none                                                                        |

The README credits Animate.css as the inspiration for the set (`README.md:211`).

### Exact keyframes

All [S], copied from the files named.

**Slides** (`sliding-entrances.js:1-18`, `sliding-exits.js:1-18`)

```js
slideInUp:    { from: { translateY: 100 },  to: { translateY: 0 } }
slideInDown:  { from: { translateY: -100 }, to: { translateY: 0 } }
slideInLeft:  { from: { translateX: -100 }, to: { translateX: 0 } }
slideInRight: { from: { translateX: 100 },  to: { translateX: 0 } }
slideOutDown: { from: { translateY: 0 }, to: { translateY: 100 } }
slideOutUp:   { from: { translateY: 0 }, to: { translateY: -100 } }
slideOutLeft: { from: { translateX: 0 }, to: { translateX: -100 } }
slideOutRight:{ from: { translateX: 0 }, to: { translateX: 100 } }
```

The fixed 100 is the "margin" upstream's comment refers to (`upstream/src/utils.ts:9-10`). Upstream replaced all eight with the same shape using the window height for vertical slides and the window width for horizontal ones (`utils.ts:11-20`). Only the slides were overridden: `fadeInUp` kept 100, `fadeInUpBig` 500, `bounceInUp` 800 and so on.

**Fades** (`fading-entrances.js:14-21`, `fading-exits.js:14-21`)

```js
fadeIn:  { from: { opacity: 0 }, to: { opacity: 1 } }
fadeOut: { from: { opacity: 1 }, to: { opacity: 0 } }
```

**Zooms** (`zooming-entrances.js:24-36`, `zooming-exits.js:25-38`)

```js
zoomIn:  { from: { opacity: 0, scale: 0.3 }, 0.5: { opacity: 1 }, to: { opacity: 1, scale: 1 } }
zoomOut: { from: { opacity: 1, scale: 1 }, 0.5: { opacity: 1, scale: 0.3 }, to: { opacity: 0, scale: 0 } }
```

Directional zooms (`zooming-entrances.js:3-22`), with `modifier = clamp(pivotPoint, -1, 1)` and pivot points `60` (`zoomInDown`), `-60` (`zoomInUp`), `10` (`zoomInLeft`), `-10` (`zoomInRight`):

```js
{ easing: Easing.bezier(0.175, 0.885, 0.32, 1),
  0:   { opacity: 0, scale: 0.1,   [translate]: modifier * -1000 },
  0.6: { opacity: 1, scale: 0.457, [translate]: pivotPoint },
  1:   { scale: 1, [translate]: 0 } }
```

The exits mirror this at 0, 0.4 and 1 (`zooming-exits.js:3-23`).

**Bounces** (`bouncing-entrances.js:1-23`, `bouncing-exits.js:1-20`)

```js
bounceIn:  { 0: { opacity: 0, scale: 0.3 }, 0.2: { scale: 1.1 }, 0.4: { scale: 0.9 },
             0.6: { opacity: 1, scale: 1.03 }, 0.8: { scale: 0.97 }, 1: { opacity: 1, scale: 1 } }
bounceOut: { 0: { opacity: 1, scale: 1 }, 0.2: { scale: 0.9 }, 0.5: { opacity: 1, scale: 1.11 },
             0.55: { scale: 1.11 }, 1: { opacity: 0, scale: 0.3 } }
```

**flipInX** (`flippers.js:1-25`)

```js
{ easing: 'ease-in',
  style: { backfaceVisibility: 'visible', perspective: 400 },
  0:   { opacity: 0, rotateX: '90deg' },
  0.4: { rotateX: '-20deg' },
  0.6: { opacity: 1, rotateX: '10deg' },
  0.8: { rotateX: '-5deg' },
  1:   { opacity: 1, rotateX: '0deg' } }
```

**lightSpeedIn** (`lightspeed.js:1-21`)

```js
{ easing: 'ease-out',
  0:   { opacity: 0, translateX: 200, skewX: '-30deg' },
  0.6: { opacity: 1, translateX: 0,   skewX: '20deg' },
  0.8: { skewX: '-5deg' },
  1:   { opacity: 1, translateX: 0,   skewX: '0deg' } }
```

## 6. The easing registry

[S] `easing.js:3-45`, 29 entries. A function may be passed anywhere a name is accepted (`createAnimatableComponent.js:401-403`, `typings/react-native-animatable.d.ts:17-18`).

| Name                | Function                                   |
| ------------------- | ------------------------------------------ |
| `linear`            | `Easing.linear`                            |
| `ease`              | `Easing.bezier(0.25, 0.1, 0.25, 1)`        |
| `ease-in`           | `Easing.bezier(0.42, 0, 1, 1)`             |
| `ease-out`          | `Easing.bezier(0, 0, 0.58, 1)`             |
| `ease-in-out`       | `Easing.bezier(0.42, 0, 0.58, 1)`          |
| `ease-in-cubic`     | `Easing.bezier(0.55, 0.055, 0.675, 0.19)`  |
| `ease-out-cubic`    | `Easing.bezier(0.215, 0.61, 0.355, 1.0)`   |
| `ease-in-out-cubic` | `Easing.bezier(0.645, 0.045, 0.355, 1.0)`  |
| `ease-in-circ`      | `Easing.bezier(0.6, 0.04, 0.98, 0.335)`    |
| `ease-out-circ`     | `Easing.bezier(0.075, 0.82, 0.165, 1.0)`   |
| `ease-in-out-circ`  | `Easing.bezier(0.785, 0.135, 0.15, 0.86)`  |
| `ease-in-expo`      | `Easing.bezier(0.95, 0.05, 0.795, 0.035)`  |
| `ease-out-expo`     | `Easing.bezier(0.19, 1.0, 0.22, 1.0)`      |
| `ease-in-out-expo`  | `Easing.bezier(1.0, 0.0, 0.0, 1.0)`        |
| `ease-in-quad`      | `Easing.bezier(0.55, 0.085, 0.68, 0.53)`   |
| `ease-out-quad`     | `Easing.bezier(0.25, 0.46, 0.45, 0.94)`    |
| `ease-in-out-quad`  | `Easing.bezier(0.455, 0.03, 0.515, 0.955)` |
| `ease-in-quart`     | `Easing.bezier(0.895, 0.03, 0.685, 0.22)`  |
| `ease-out-quart`    | `Easing.bezier(0.165, 0.84, 0.44, 1.0)`    |
| `ease-in-out-quart` | `Easing.bezier(0.77, 0.0, 0.175, 1.0)`     |
| `ease-in-quint`     | `Easing.bezier(0.755, 0.05, 0.855, 0.06)`  |
| `ease-out-quint`    | `Easing.bezier(0.23, 1.0, 0.32, 1.0)`      |
| `ease-in-out-quint` | `Easing.bezier(0.86, 0.0, 0.07, 1.0)`      |
| `ease-in-sine`      | `Easing.bezier(0.47, 0.0, 0.745, 0.715)`   |
| `ease-out-sine`     | `Easing.bezier(0.39, 0.575, 0.565, 1.0)`   |
| `ease-in-out-sine`  | `Easing.bezier(0.445, 0.05, 0.55, 0.95)`   |
| `ease-in-back`      | `Easing.bezier(0.6, -0.28, 0.735, 0.045)`  |
| `ease-out-back`     | `Easing.bezier(0.175, 0.885, 0.32, 1.275)` |
| `ease-in-out-back`  | `Easing.bezier(0.68, -0.55, 0.265, 1.55)`  |

**Default.** [S] `'ease'`, for animations (`createAnimatableComponent.js:395`) and for timed transitions (`:117`).

**Not the same as React Native's `Easing.ease`.** [S] RN defines `Easing.ease` as `bezier(0.42, 0, 1, 1)` (`RN/Libraries/Animated/Easing.js:94-101`), which is the curve animatable calls `ease-in`.

**Unknown name.** [I] The lookup yields `undefined` (`:401-403`). `Animated.timing` then uses its own default, `Easing.inOut(Easing.ease)` (`RN/Libraries/Animated/animations/TimingAnimation.js:52-60,80`). There is no error, and with `direction: 'reverse'` `Easing.out(undefined)` would fail when called.

## 7. Known problems relevant to us

From `gh issue list -R oblador/react-native-animatable --state open` (160 open issues and 9 open pull requests on 2026-12-18) and targeted `gh search issues` queries.

**Searched for and not found.** Searches for `fabric`, `TurboModule` and `bridgeless` returned nothing. No issue in animatable's tracker mentions a "`translateX` must be a number" invariant. The `translateX` and `must be` searches return only usage questions. That report, if it exists, is not in this tracker, and no cause is attributed here.

**New Architecture.**

- [R] #411 asks when the maintainers will support the New Architecture (2025-01-05, 8 comments). One commenter reports it working in a bare app (2025-01-20). Another says it does not work on RN 0.77 (2025-04-23). Another says the modal flickers on the New Architecture (2025-08-26). None of the eight comments is from the repository owner (checked through `authorAssociation`).
- [R] #401 "FadeIn issue on Android" (2023-04-04): `Error while updating property 'backfaceVisibility' of a view managed by: RCTView`. Commenters tie it to the New Architecture and to react-native-modal, and one fixed it by removing `backfaceVisibility` from the flip definitions.
- [S] The only place `backfaceVisibility` is set is the static `style` key of the four flips (`definitions/flippers.js:3-6,29-32,54-57,73-76`), merged into an `Animated` component's style alongside animated values (`createAnimatableComponent.js:88-89`). [I] How a flip's static style reaches a `fadeOut` call is not explained by the report. The persistence of `animationStyle` after an animation (section 2) is one candidate.
- [I] A flicker on open or close is what the run sequence would produce on any architecture. `animate()` first commits a render with the new animation's interpolation on the value left by the previous one, and only then calls `setValue(origin)` (`:357-377,399`). After an entrance the value rests at 1. Committing `slideOutDown` on it puts the content at the end of the exit for a frame before it is reset to 0. Likewise upstream's content mounts with no animation style, in place, before the entrance's first frame. This is consistent with upstream's `hideModalContentWhileAnimating` prop (`upstream/src/modal.tsx:755-764`). Not verified by running anything.

**Native driver.**

- [R] #366 asks which animations work with `useNativeDriver`. Unanswered. [S] The source has no such list (section 2).
- [R] #318: with `useNativeDriver` and an opacity transition, an Android view jumps to visible when native UI opens. The repository owner suggested reporting it to React Native.
- [R] #236 asks for `useNativeDriver` as an argument to `animate()`. [S] It is a prop only (`:393`).
- [R] #309: the RN 0.62 warning that `useNativeDriver` must be specified. [S] 1.4.0 always passes it, defaulting to `false` (`:103,190,420`).

**Deprecated or legacy API in the implementation.** [S]

- `UNSAFE_componentWillReceiveProps` drives prop-triggered animations and transitions (`:321-349`). Issues #278, #293, #310 and #180 ask for its removal. Pull request #413 (2025-05-20) does it and is unmerged.
- `prop-types` is the package's one runtime dependency (`package.json:72-74`), used with `static propTypes` and `static defaultProps` on a class component (`:135-192`).
- `setNativeProps` is forwarded to the wrapped component (`:295-299`).

**Behavioural bugs in the source.** Each is described in the section noted.

| Problem                                                                                         | Where                                  | Section |
| ----------------------------------------------------------------------------------------------- | -------------------------------------- | ------- |
| Duration 0 runs for 1000 ms. [R] #116, open since 2017. Fix in unmerged PR #272                 | `createAnimatableComponent.js:113,419` | 2       |
| `typeof value` on an undeclared name disables the direct numeric transition path                | `:459,509`                             | 4       |
| An interrupted transition starts from the previous target                                       | `:468,532`                             | 4       |
| No duration means a spring                                                                      | `:108-120`                             | 4       |
| Function easings are invisible to the cache key                                                 | `createAnimation.js:28`                | 1       |
| A property in one keyframe throws in RN                                                         | `createAnimation.js:63-72`             | 1       |
| `animate()` always restarts from the origin. Nothing can be reversed or continued               | `createAnimatableComponent.js:399`     | 2       |
| The user's `transform` is replaced while an animation style is present                          | `:597-601`                             | 2       |
| `stopAnimation` clears the animation style, so the view snaps to its unanimated style. [R] #214 | `:379-384`                             | 2       |

**Reports whose cause is not in animatable's source.**

- [R] #409 "Slide Out animation broken on v1.4.0": slides stop about a third of the way. [S] `git diff v1.3.3 v1.4.0 -- definitions` is empty, and the diff of `createAnimation.js` and `createAnimatableComponent.js` is formatting plus the `isInteraction` prop and the `iterationDelay` change. Nothing in it changes a slide's distance. The cause is unexplained by the source.
- [R] #412 reports that `slideOutDown` stops mid-screen after an orientation change. [S] animatable's own slides travel a fixed 100 and do not depend on orientation. [I] The description matches upstream's override, which reads the window size once at import (`upstream/src/utils.ts:6`).

## 8. Maintenance status

[S] Facts on 2026-12-18:

- Last commit on `master`: `dfd7413`, titled `Release 1.4.0`, 2023-10-26 18:45 +0200. GitHub's `pushed_at` is 2023-10-26T16:46:05Z.
- Last release: `v1.4.0`, GitHub release and npm publish both 2023-10-26. npm's `latest` tag is `1.4.0`.
- Previous release: `v1.3.3`, 2019-10-13. Between the two tags there are 11 commits (`git rev-list --count v1.3.3..v1.4.0`): six from 2019-10-23 to 2023-05-17, then five on the release day.
- The repository is not archived. It has 160 open issues and 9 open pull requests. The newest pull request is from 2026-07-21, and three from 2025 and 2026 have no merge.
- Open issues asking whether it is maintained: #284 (2019), #336 (2020), #403 (2023). No comment from the repository owner on #403 or #411.
- Its development dependencies pin React 18.2.0 and React Native 0.72.6 (`package.json`).

So: no commit and no release for a little over three years.

## Gap list

"Ours" cites the working tree. "Visible" means a user moving from upstream would see or hit the difference.

### Compiler

| Mechanic                          | animatable                                                                                        | Ours                                                                                                                                          | Status                                                                                                                                                                                                                                                                                                                           |
| --------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keyframe keys                     | `from`, `to`, numeric 0 to 1. Others dropped silently. Fewer than two throws                      | Same keys. Invalid ones warn and are skipped. Fewer than two is not checked (`ours/src/animations.ts:134-160`)                                | Equivalent for valid input                                                                                                                                                                                                                                                                                                       |
| Missing values                    | Not filled. Each property has a sparse range and extends linearly                                 | Filled: an entrance holds its first value at the start and ends at identity. An exit starts at identity and holds its last value (`:207-217`) | **Visible** for custom definitions only. Among the 62 built-ins the only property without a point at both 0 and 1 is `opacity` in the four directional `zoomIn*` and the four directional `bounceIn*`. It reaches 1 at 0.6 and extends to 1.67, which shows the same as our fill to 1, assuming opacity above 1 renders as 1 [I] |
| Property in one keyframe          | Throws in RN                                                                                      | Works, through the fill                                                                                                                       | Ours is safer                                                                                                                                                                                                                                                                                                                    |
| Top-level easing as function      | Used                                                                                              | Used (`:157-158`)                                                                                                                             | Equivalent                                                                                                                                                                                                                                                                                                                       |
| Top-level easing as name          | Looked up in the 29-entry table                                                                   | Ignored: anything that is not a function becomes `Easing.ease` (`:157-158`)                                                                   | **Missing, visible**                                                                                                                                                                                                                                                                                                             |
| Default easing, custom definition | `ease` = `bezier(0.25, 0.1, 0.25, 1)`                                                             | `Easing.ease` = `bezier(0.42, 0, 1, 1)`, animatable's `ease-in`                                                                               | **Visible**                                                                                                                                                                                                                                                                                                                      |
| Per-keyframe easing               | Does not exist. Breaks if written                                                                 | Skipped as an unsupported property with a warning                                                                                             | Nothing to port                                                                                                                                                                                                                                                                                                                  |
| `style` key                       | Merged as static style                                                                            | Treated as a keyframe key, fails the range check, skipped with a warning (`:140-144`)                                                         | **Missing**. Needed by the four flips                                                                                                                                                                                                                                                                                            |
| `transform: [...]` in a keyframe  | Flattened                                                                                         | Warned about and ignored (`:145-151`)                                                                                                         | **Missing, visible**                                                                                                                                                                                                                                                                                                             |
| Animatable properties             | Any style key. 12 transforms wrapped                                                              | 7: `opacity`, `translateX`, `translateY`, `scale`, `scaleX`, `scaleY`, `rotate` (`:21-29`)                                                    | **Missing**: `rotateX`, `rotateY`, `rotateZ`, `skewX`, `skewY`, `perspective`, and all non-transform styles (colours, radius, layout)                                                                                                                                                                                            |
| Transform order                   | First appearance in the definition. `style`'s `perspective` first                                 | Fixed: the order of `PROPERTIES` (`:196`)                                                                                                     | **Visible** when a definition scales or rotates before it translates (the directional `zoomIn*` and `zoomOut*`, and custom definitions)                                                                                                                                                                                          |
| Cache                             | By `JSON.stringify`, loses function easings                                                       | `useMemo` on the prop identity (`ours/src/Modal.tsx:237-249`)                                                                                 | Ours is correct. An inline object literal recompiles each render, which is cheap                                                                                                                                                                                                                                                 |
| Types                             | `CustomAnimation<TextStyle & ViewStyle & ImageStyle>` with `style` and `easing: name or function` | `CustomAnimation` with seven properties and a function easing (`ours/src/types.ts:28-49`)                                                     | **Visible** as type errors when migrating                                                                                                                                                                                                                                                                                        |

### Runner

| Mechanic                                                                  | animatable                                                                                                                              | Ours                                                                                                      | Status                                                                          |
| ------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| One value plus `interpolate`                                              | Yes                                                                                                                                     | Yes (`ours/src/animations.ts:189-234`)                                                                    | Equivalent                                                                      |
| Exit animations                                                           | A separate run from 0 to 1 on the exit's ranges                                                                                         | The same progress value driven from 1 to 0, with the exit's ranges mirrored (`:218-225`)                  | Equivalent on screen for an uninterrupted run                                   |
| Interruption                                                              | Restarts from the origin. Upstream queued the opposite animation until the current one ended (`upstream/src/modal.tsx:549-551,580-581`) | Reverses from the current position and shortens the duration in proportion (`ours/src/Modal.tsx:324-335`) | Different on purpose. Ours is the goal                                          |
| Duration                                                                  | `0` becomes 1000 ms                                                                                                                     | `0` is instant                                                                                            | Different on purpose                                                            |
| End signal                                                                | Promise of `{finished}`                                                                                                                 | `settled` dispatched when finished (`ours/src/Modal.tsx:354-358`)                                         | Internal. No gap                                                                |
| `delay`, `direction`, `iterationCount`, `iterationDelay`, `isInteraction` | Props of the component                                                                                                                  | None                                                                                                      | Not part of upstream's typed API. Reachable only through untyped prop spreading |
| `useNativeDriver` default                                                 | `false` in both animatable and upstream                                                                                                 | `true` off web, fixed at mount (`ours/src/Modal.tsx:164-168`)                                             | **Visible** once non-native properties are accepted: they need the JS driver    |
| User `transform`                                                          | Replaced by the animation's                                                                                                             | Appended after the animation's (`ours/src/Modal.tsx:641-648`)                                             | Ours is better                                                                  |
| Style after the animation                                                 | The last animation's style persists                                                                                                     | The interpolation at progress 1 persists, which is the rest state                                         | Equivalent when the entrance ends at identity                                   |

### Presets and easing

| Mechanic           | animatable (with upstream's overrides)                                                | Ours                                                                                                                | Status                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Names              | 62                                                                                    | 22 (`ours/src/animations.ts:64-110`)                                                                                | **40 missing**: `bounce`, `bounceIn{Up,Down,Left,Right}`, `bounceOut{Up,Down,Left,Right}`, `fadeIn{Up,Down,Left,Right}Big`, `fadeOut{Up,Down,Left,Right}Big`, `flash`, `flip{In,Out}{X,Y}`, `jello`, `lightSpeedIn`, `lightSpeedOut`, `pulse`, `rotate`, `rubberBand`, `shake`, `swing`, `tada`, `wobble`, `zoomIn{Up,Down,Left,Right}`, `zoomOut{Up,Down,Left,Right}` |
| Unknown name       | Throws. In upstream the promise rejects unhandled and [I] `isTransitioning` stays set | Warns once and fades (`:170-175`)                                                                                   | Different on purpose. Today it also catches the 40 valid names above                                                                                                                                                                                                                                                                                                   |
| Slide distance     | Window size read once at import                                                       | Live window size or the `deviceWidth`/`deviceHeight` props (`:67-74`)                                               | Ours is better. Same on a device that does not rotate                                                                                                                                                                                                                                                                                                                  |
| Slide, fade easing | `ease` both ways                                                                      | `Easing.out(Easing.cubic)` in, `Easing.in(Easing.cubic)` out (`:45-62`)                                             | **Visible** on the default animation                                                                                                                                                                                                                                                                                                                                   |
| `zoomIn`           | Three keyframes: opacity reaches 1 at 0.5. `ease`                                     | Two keyframes: opacity and scale together. Cubic out (`:87`)                                                        | **Visible**                                                                                                                                                                                                                                                                                                                                                            |
| `zoomOut`          | Scale 1 to 0.3 by 0.5 at full opacity, then to 0 while fading. `ease`                 | Scale to 0.3 and opacity to 0 together. Cubic in (`:88`)                                                            | **Visible**                                                                                                                                                                                                                                                                                                                                                            |
| `bounceIn`         | Six keyframes. `ease`                                                                 | Same keyframes. `Easing.ease`, which is `ease-in` (`:90-100`)                                                       | **Visible** (easing only)                                                                                                                                                                                                                                                                                                                                              |
| `bounceOut`        | Five keyframes, peak 1.11 held from 0.5 to 0.55. `ease`                               | Four keyframes, peak 1.1, no hold. `Easing.ease` (`:101-109`)                                                       | **Visible**                                                                                                                                                                                                                                                                                                                                                            |
| Easing names       | 29                                                                                    | None                                                                                                                | **Missing**                                                                                                                                                                                                                                                                                                                                                            |
| Backdrop           | `transitionTo` with `ease`. A spring per swipe move                                   | `Animated.timing` with RN's default `inOut(ease)`. Swipe sets the value directly (`ours/src/Modal.tsx:344-352,566`) | Slightly different curve. Ours avoids the spring and the per-move `setState`                                                                                                                                                                                                                                                                                           |

### Registry and transitions

| Mechanic                             | animatable | Ours                                            | Status                                                                                                 |
| ------------------------------------ | ---------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `registerAnimation`, global registry | Yes        | None                                            | **Visible** only to apps that registered their own names through animatable and passed them as strings |
| `createAnimation`                    | Exported   | Not exported                                    | Upstream did not re-export it either                                                                   |
| `transitionTo` / `transition`        | Yes        | None. The backdrop is a second `Animated.Value` | Not needed                                                                                             |

## Recommendations

### Adopt as is

1. **Definition data: all 62 built-ins, with their numbers unchanged.** This is what "looks the same" depends on. Replace our `zoomIn`, `zoomOut` and `bounceOut` with animatable's keyframes. Keep the declared easings exactly: the directional zooms' bezier, `ease-in` on `flipInX` and `flipInY`, `ease-out` and `ease-in` on the light speeds, nothing on the rest. Every property they animate is `opacity` or a transform on RN's native allowlist, so all 62 can run on the native driver.
2. **The easing table: 29 names, and `ease` as the default** for definitions without one, presets included. Define our own `ease` constant as `Easing.bezier(0.25, 0.1, 0.25, 1)`. Do not use RN's `Easing.ease`. This is the single change with the widest visible effect, because it alters the default `slideInUp` and `slideOutDown`.
3. **Sparse per-property ranges with linear extension,** in place of the identity and hold fill. It is the only way custom definitions that leave a property out of their first or last keyframe match. The built-ins do not depend on it (see the gap list), so this item matters only for custom definitions. It maps onto our mirrored exit unchanged: reverse the points and use `1 - at`.
4. **`style` key, `transform: [...]` flattening, and the twelve wrapped transforms,** with transform order by first appearance and the `style` key's `perspective` first. Needed for the flips, the light speeds, `jello`, and for the directional zooms to keep their scaled translation.
5. **Key parsing rules:** `from`, `to`, numbers 0 to 1.

### Adopt differently

1. **Slides:** keep our live window size. Upstream's override is what users know. Reading the size at import is its bug (#412's symptom).
2. **A property that appears in one keyframe:** treat it as a constant instead of letting RN throw. Extension with a single point has no slope, so a constant is the natural reading.
3. **`backfaceVisibility` in the flips:** carry over `perspective: 400` and leave `backfaceVisibility: 'visible'` out. `visible` is the default, so it adds nothing, and it is the property named in #401's Android error.
4. **Unknown easing name:** warn once and use `ease`. animatable silently falls through to RN's default curve.
5. **Unknown animation name:** keep our warning and fade. Upstream's behaviour is a rejected promise and, by inference, a modal that can no longer transition.
6. **Non-native properties in custom definitions** (colours and radius are native in RN 0.88.2, layout properties such as `height` or `marginTop` are not). Upstream ran everything on the JS driver by default, so such definitions worked. Keep the native driver as our default, and choose the driver when the modal mounts from the two resolved animations: native when every animated key is `opacity` or one of the twelve transforms, JS otherwise, with one development warning naming the key. An explicit `useNativeDriver` prop wins. The driver is already fixed per mount (`ours/src/Modal.tsx:164-168`), so a definition that changes to a non-native one later needs either the same warning or a separate JS-driven value. This is a design decision to settle, not something the source dictates.
7. **Types:** widen `CustomAnimation` to animatable's shape (keyframes of `ViewStyle`-like objects, optional `style`, `easing` as one of the 29 names or a function) and `AnimationName` to the 62 names. This is what makes existing TypeScript call sites compile.
8. **Registry:** if we want names registered by the app to keep working, export our own `registerAnimation(name, definition)` backed by a module-level map that takes the raw definition. It cannot share animatable's registry without depending on it, so apps that registered through animatable must change one import. Do not override other libraries' names and do not register custom definitions under their JSON string.
9. **Transform composition with the user's style:** keep appending the user's `transform`. Matching animatable here would mean discarding it.

### Skip

| Mechanic                                                                  | Reason                                                                                                                                                             |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `createAnimatableComponent` and the class component                       | We render one `Animated.View`. The component brings `UNSAFE_componentWillReceiveProps`, `prop-types` and the commit-then-reset sequence that may cause the flicker |
| `animate()` restarting from the origin                                    | Incompatible with reversing mid-flight                                                                                                                             |
| `transition`, `transitionTo`, `getDefaultStyleValue`                      | Only the backdrop used them, and ours is simpler and native                                                                                                        |
| `direction`, `iterationCount`, `iterationDelay`, `delay`, `isInteraction` | Never part of the modal's typed API. If someone reports relying on the prop spreading, reconsider `easing` alone                                                   |
| The `JSON.stringify` cache and name                                       | Loses function easings                                                                                                                                             |
| Per-instance method aliases (`view.fadeIn()`)                             | No ref API on the modal's content in upstream's types                                                                                                              |
| Per-keyframe easing                                                       | Never existed                                                                                                                                                      |

### Where copying would reintroduce a bug

- **Duration 0 as 1000 ms.** A user who set `animationInTiming={0}` on upstream got a one second animation. Ours is instant. This is a visible difference we should keep and document.
- **The undeclared `value` in transitions, spring on missing duration, jump on interrupted transitions.** All in the transition path we are skipping.
- **Function easings lost in the cache key.** Do not key anything on `JSON.stringify` of a definition.
- **Slide distance read at import.**
- **`backfaceVisibility`.** See above.
- **Replacing the user's `transform`.**
- **Linear extension is the one item we adopt that has an edge.** It is needed for parity, but it means a property keeps moving past its last keyframe (harmless for opacity above 1, not for a `scale` or `translate` that stops at 0.6). That is animatable's behaviour, so existing definitions already account for it. New users may be surprised. Worth a sentence in the docs.
- **First-appearance transform order** makes the result depend on the order keys are written in. Also animatable's behaviour, also worth documenting.

### What stays ours

The runner needs no change in shape: one progress value, `interpolate` per property, native driver, reversal by driving progress back, duration scaled to the distance left. animatable's contribution is the compiler's rules and the data, both of which sit in front of `buildAnimatedStyle`.

One interaction to check when implementing: reversing mid-flight plays the entrance backwards with the entrance's easing reversed in time. With `ease` in place of cubic out, that reverse run has a different feel from today's. It is still correct, and the uninterrupted paths are the ones that must match upstream.

## Licence

[S] animatable is MIT, `Copyright (c) 2015 Joel Arvidsson` (`LICENSE`, `package.json:42`). Our package is MIT too (`ours/package.json:61`).

The MIT condition reads: "The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software." The 62 definitions and the easing table are a substantial portion, so reusing them requires shipping animatable's copyright line and the MIT permission notice with our package: for example in a third-party section of our `LICENSE` or a `NOTICE` file that is included in the published files, plus a header comment in the file that holds the data pointing to it. No other obligation follows. No dependency, no attribution in the README is required by the licence, though crediting it there is conventional.

The same notice would cover code ported from `createAnimation.js`, `flattenStyle.js` and `wrapStyleTransforms.js`. Reimplementing their documented behaviour from the description in this file does not copy them, but the data cannot be reproduced without copying, so the notice is needed either way.

This is a reading of the licence text, not legal advice. animatable's README says the set is "heavily inspired by" Animate.css (`README.md:211`). Whether anything further is owed to that project was not investigated.

## Not verified

- Nothing was run. Statements about what appears on screen are inferences from the two code bases and from RN 0.88.2's `Animated` source.
- React Native's native style allowlist was read at 0.88.2 only. The transform allowlist at 0.88.2 and 0.74.0. Versions in between were not checked.
- The causes of #401, #409 and the flicker in #411 are not established.
- Upstream react-native-modal's own issue tracker was not searched. Reports about animatable's behaviour may have been filed there instead.
