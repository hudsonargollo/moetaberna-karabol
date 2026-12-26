# Avatar builder

Original 3D "vinyl figure" with a rock vibe, generated in code with three.js (no model files).

```tsx
import { AvatarBuilder, canBuildAvatar, loadRecipe, saveBuiltAvatar } from '../avatar';

// render only where it can run; keep the photo/initials path otherwise
canBuildAvatar() && (
  <View style={{ flex: 1 }}>
    <AvatarBuilder
      initial={recipe}            // optional: loadRecipe()
      initialPhoto={photoDataUrl} // optional: suggest from a photo already taken
      busy={saving}
      onDone={(dataUrl, recipe) => saveBuiltAvatar(dataUrl, recipe).then(goOn)}
      onSkip={goOn}
    />
  </View>
);
```

- The parent must give it a bounded height (`flex: 1` inside `Screen`).
- `onDone` returns a square JPEG under the API's avatar limit; no server change needed.
- Photo suggestion runs on the phone (MediaPipe); the photo is not uploaded. Model files
  (about 25 MB) come from jsDelivr and Google's model bucket on first use.
- The recipe is kept on the device only, so another phone starts from the default.
