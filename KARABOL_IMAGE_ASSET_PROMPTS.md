# KARABOL — Complete Image Asset Prompts & Iteration Guide

A comprehensive prompt specification and asset catalog for generating and recreating all visual assets across the Karabol platform:
- **Patron Mobile Web App**: [karabol.clubemkt.online/app](https://karabol.clubemkt.online/app)
- **Venue & Host Panel**: [karabol.clubemkt.online/panel](https://karabol.clubemkt.online/panel)
- **Super Admin Panel**: [karabol.clubemkt.online/admin](https://karabol.clubemkt.online/admin)
- **TV Stage Board**: [karabol.clubemkt.online/board](https://karabol.clubemkt.online/board?venue=moe)
- **Landing Page**: [karabol.clubemkt.online](https://karabol.clubemkt.online)

---

## 🎨 Global Visual Directives (Base Style Lock)

To maintain 100% visual consistency across all Midjourney, Flux, DALL-E, or Stable Diffusion generations:

* **Aesthetic & Rendering**: Stylized 3D character render, premium vinyl collectible toy meets Pixar/Overwatch styling, smooth subsurface scattering, tactile matte silicone and satin fabric finishes.
* **Palette**: 
  * Backgrounds: Deep Midnight Obsidian (`#0B0D13`, `#121520`).
  * Neon Accents: Electric Lime (`#A3E635`), Hot Magenta (`#F43F5E`), Cyber Cyan (`#06B6D4`), Royal Purple (`#8B5CF6`), Radiant Gold (`#F59E0B`).
* **Lighting**: Dark-mode concert rim lighting, volumetric laser haze, high-specular chrome reflections on vintage microphones.
* **Standard Negative Prompt**: `photorealistic human, uncanny valley, 2D flat vector, low polygon, watermark, bad anatomy, extra limbs, washed out pastel colors, daytime sunlight, white background.`

---

## 1. Brand Identity & Badges

### 1.1 `logo.webp` / `wordmark-hero.webp`
* **Placement**: Splash screens, headers, TV stage board idle splash.
* **Aspect Ratio**: `16:9` / `1:1`
* **Prompt**:
```text
3D premium badge logo typography for "KARABOL", stylized bold graffiti-futuristic 3D extruded lettering, glowing electric lime green and vibrant neon magenta gradient accents, glossy metallic microphone with an electric lightning bolt wrapped around the letter 'O', subtle confetti particles and neon sparks orbiting the logo, dark matte obsidian podium background, cinematic studio concert lighting, 8k resolution, Octane render, raytracing, unreal engine 5 style --ar 16:9 --stylize 250 --v 6.1
```

### 1.2 `rei-de-la-noche.webp` (King of the Night Trophy)
* **Placement**: Leaderboard #1 male performer badge / top scorer reward.
* **Aspect Ratio**: `1:1`
* **Prompt**:
```text
3D icon badge emblem of "Rey de la Noche", an ornate royal king's crown made of polished gold and glowing cyan neon tubes, embedded with emerald and sapphire gems, wrapped around a floating golden vintage microphone, with electric lightning bolts and floating 3D musical notes. Centered composition, floating on a dark reflective pedestal, volumetric studio rim lighting, 3D collectible badge style, 8k, Octane render --ar 1:1 --stylize 250 --v 6.1
```

### 1.3 `reina-de-la-noche.webp` (Queen of the Night Tiara)
* **Placement**: Leaderboard #1 female performer badge / top scorer reward.
* **Aspect Ratio**: `1:1`
* **Prompt**:
```text
3D icon badge emblem of "Reina de la Noche", a dazzling royal queen's tiara crown crafted from rose gold and glowing hot magenta neon accents, encrusted with radiant diamonds and rubies, hovering above a glowing rose-gold microphone with orbiting sparkling starbursts and 3D musical notes. Centered composition, dark moody background, high-specular reflections, 3D collectible badge render, 8k --ar 1:1 --stylize 250 --v 6.1
```

---

## 2. Mascot Characters (The 10 Crew Members)

---

### 1. KARABOY — The Frontman Host
* **Tagline**: *"¡El show empieza contigo!"*
* **Accent Color**: Electric Lime (`#A3E635`)

#### Full Hero (`karaboy-hero.webp`):
```text
Full-body 3D character render of "Karaboy", a charismatic, cool Bolivian teenage karaoke host and singer, stylized 3D vinyl collectible toy aesthetic, wearing a backwards neon lime green snapback cap, trendy dark purple streetwear bomber jacket with traditional Andean geometric aguayo embroidery on the sleeves, ripped dark denim jeans, and glowing high-top sneakers. He is holding a vintage silver dynamic microphone enthusiastically in one hand, winking with a confident smile, mid-performance hype pose. Dark concert arena background with volumetric lime and magenta laser beams, smoke haze, vibrant concert lighting, Octane render, 8k --ar 1:1 --stylize 300 --v 6.1
```

#### Avatar Head (`karaboy-face.webp`):
```text
Close-up 3D character bust avatar portrait of Karaboy, charismatic smiling boy wearing a backwards neon lime green snapback cap, expressive joyful eyes, glowing studio rim lighting in magenta and lime, microphone held near his chin, centered composition, clean dark atmospheric background, 3D collectible toy style, 8k render --ar 1:1 --stylize 250 --v 6.1
```

---

### 2. CAPI — The Chill Balladeer
* **Tagline**: *"Karaoke es vida, bro."*
* **Accent Color**: Royal Purple (`#8B5CF6`)

#### Full Hero (`capi-hero.webp` / `capybara-hero.webp`):
```text
Full-body 3D stylized character render of "Capi", a delightfully chill and suave anthropomorphic Capybara karaoke singer, Pixar vinyl art style, wearing a cozy oversized neon purple knit sweater with colorful South American tribal trim, small retro tinted oval sunglasses perched on his snout, holding a vintage golden ribbon microphone smoothly with one paw, other paw holding a tropical mocktail with a little umbrella. Ultra-relaxed confident expression, eyes half-closed enjoying the melody. Dark karaoke VIP lounge background with purple and cyan ambient neon glow, soft volumetric lighting, Octane render, 8k --ar 1:1 --stylize 300 --v 6.1
```

#### Avatar Head (`capi-head.webp`):
```text
Close-up 3D avatar head bust of Capi the capybara, wearing tiny retro sunglasses on his snout, cozy purple collar visible, serene blissful smile, vintage gold microphone held close, neon purple and lime dual rim lighting, dark moody background, stylized 3D art toy aesthetic, 8k --ar 1:1 --stylize 250 --v 6.1
```

---

### 3. SOMBRERO — The Camba Legend
* **Tagline**: *"¡Bienvenidos al show, mi gente!"*
* **Accent Color**: Hot Magenta (`#F43F5E`)

#### Full Hero (`elsombrero-hero.webp`):
```text
Full-body 3D character render of "El Sombrero", a suave and stylish anthropomorphic mascot proudly wearing an authentic traditional Bolivian woven Sombrero de Saó with a colorful ribbon band, modern tropical party shirt with neon foliage prints over a dark tee, dark trousers, and stylish white sneakers. Holding a wireless microphone, gesturing warmly toward the crowd with an open hand, vibrant showman entertainer posture. Dark lounge background with magenta spotlights and warm amber stage glow, stylized 3D vinyl character style, 8k, Octane render --ar 1:1 --stylize 300 --v 6.1
```

#### Avatar Head (`elsombrero-head.webp`):
```text
Close-up 3D bust portrait of El Sombrero, wearing the iconic traditional Bolivian Sombrero de Saó hat with detailed woven palm texture, cool aviator sunglasses reflecting neon stage lights, confident charming smile, holding a microphone, strong magenta rim lighting, dark background, 3D stylized render --ar 1:1 --stylize 250 --v 6.1
```

---

### 4. CAMBITA — The Tropical Power Diva
* **Tagline**: *"Tu voz, tu poder."*
* **Accent Color**: Hot Magenta (`#F43F5E`)

#### Full Hero (`cambita-hero.webp`):
```text
Full-body 3D stylized character render of "Cambita", an energetic, fashionable young Bolivian female singer with sun-kissed skin and voluminous curly hair adorned with glowing tropical orchids and feathers. Wearing a modern cyber-fusion tipoy dress with neon magenta accents and golden fringe details. Belting out a high note into a sparkling crystalline microphone, dynamic powerhouse vocal pose. Dark nightclub stage with magenta and golden confetti rain, laser lights, vibrant volumetric atmosphere, 3D vinyl collectible aesthetic, 8k --ar 1:1 --stylize 300 --v 6.1
```

#### Avatar Head:
```text
Close-up 3D avatar bust portrait of Cambita, beautiful expressive face singing with passion, glowing tropical flowers in her curly hair, crystalline microphone in hand, radiant magenta and cyan concert rim lighting, dark background, stylized 3D toy render --ar 1:1 --stylize 250 --v 6.1
```

---

### 5. ALPACHO — The Andean Rockstar
* **Tagline**: *"Campeón desde el día uno."*
* **Accent Color**: Electric Lime (`#A3E635`)

#### Full Hero (`alpacho-hero.webp`):
```text
Full-body 3D character render of "Alpacho", an ultra-cool fluffy Andean Alpaca rockstar, stylized 3D vinyl art toy style, wearing a vibrant multi-colored hand-woven Bolivian aguayo scarf wrapped around its neck, chunky neon lime green shutter shades, leather rock jacket, standing upright on two legs holding a studded wireless microphone like a rock icon. Rocker smirk expression, stylish fluffy wool texture with smooth tactile clay finish. Dark concert stage with lime green laser grids and smoke haze, 8k, Octane render --ar 1:1 --stylize 300 --v 6.1
```

#### Avatar Head:
```text
Close-up 3D avatar head bust of Alpacho the alpaca, fluffy stylized wool, glowing lime shutter sunglasses, colorful aguayo scarf collar, microphone held up, neon lime and violet concert lighting, dark atmospheric background, 3D art toy aesthetic, 8k --ar 1:1 --stylize 250 --v 6.1
```

---

### 6. SUPAY — The Diablada Firestarter
* **Tagline**: *"¡Vamos a prender el bar!"*
* **Accent Color**: Hot Magenta (`#F43F5E`)

#### Full Hero (`diablada-hero.webp`):
```text
Full-body 3D stylized character render of "Supay", inspired by the iconic Bolivian Oruro Diablada mask dancer reimagined as a modern karaoke superstar. Elaborate stylized demon mask with spiraling golden horns, friendly expressive glowing eyes, ornate hand-painted floral and serpent motifs, wearing a dark velvet cape with glowing neon magenta and gold embroidery, holding a microphone that emanates harmless playful neon fire sparks. Dynamic carnival leap pose. Dark stage background with magenta and fiery amber spotlights, 3D vinyl collectible aesthetic, 8k --ar 1:1 --stylize 300 --v 6.1
```

#### Avatar Head:
```text
Close-up 3D avatar head portrait of Supay, intricate friendly Diablada mask with gleaming horns and vibrant traditional colors, neon magenta glow from the eyes, holding a glowing microphone, dark smoky background, high-contrast rim lighting, 3D stylized art toy render --ar 1:1 --stylize 250 --v 6.1
```

---

### 7. JUCUMARI — The Smooth Flow Giant
* **Tagline**: *"Tranqui. Puro flow."*
* **Accent Color**: Cyber Cyan (`#06B6D4`)

#### Full Hero (`bear-hero.webp` / `jucumari-hero.webp`):
```text
Full-body 3D stylized character render of "Jucumari", an Andean spectacled bear (Oso de Anteojos) with iconic golden-tan facial eye markings, stylized friendly 3D vinyl toy aesthetic. Wearing a comfortable dark cyan oversized hoodie with subtle Bolivian geometric prints, thick golden chain necklace with a microphone pendant, professional DJ headphones around his neck, holding a classic retro chrome microphone with deep soulful groove. Confident friendly smirk. Dark lounge stage with cyan and deep blue mood lighting, soft fog, 8k, Octane render --ar 1:1 --stylize 300 --v 6.1
```

#### Avatar Head:
```text
Close-up 3D bust avatar of Jucumari the spectacled bear, distinct golden markings around eyes, headphones resting on shoulders, warm relaxed smile, holding microphone, cyber cyan and deep indigo lighting, dark background, 3D stylized character render --ar 1:1 --stylize 250 --v 6.1
```

---

### 8. PARABA — The Hype Broadcaster
* **Tagline**: *"¡Yo te anuncio bien fuerte!"*
* **Accent Color**: Cyber Cyan (`#06B6D4`)

#### Full Hero (`paraba-hero.webp`):
```text
Full-body 3D character render of "Paraba", a vibrant anthropomorphic Bolivian Macaw parrot (Paraba Barba Azul / Scarlet Macaw hybrid), rich glossy blue, yellow, and red stylized feathers. Wearing a sleek neon cyan DJ headset with a boom mic, stylish pilot aviator jacket with rolled-up sleeves, standing upright in an energetic MC announcing pose with wings gesturing dynamically. Highly expressive cheerful beak smile. Dark party arena background with cyan and golden light streaks, 3D vinyl toy aesthetic, 8k --ar 1:1 --stylize 300 --v 6.1
```

#### Avatar Head:
```text
Close-up 3D avatar head bust of Paraba the Macaw, sleek colorful feathers, glowing cyan DJ headset, expressive bright eyes, beak open in excitement, vibrant cyan and magenta rim lighting, dark background, 3D art toy style --ar 1:1 --stylize 250 --v 6.1
```

---

### 9. TAITETÚ — The Punk-Rock Wild Boar
* **Tagline**: *"Tres, dos, uno… ¡dale!"*
* **Accent Color**: Cyber Cyan (`#06B6D4`)

#### Full Hero (`taitetu-hero.webp`):
```text
Full-body 3D character render of "Taitetú", a wild and energetic Bolivian Chaco Peccary (wild boar) rock singer, stylized 3D vinyl toy aesthetic, featuring a cool spiked mohawk hairstyle, small curved tusks with a playful grin, wearing a studded denim sleeveless vest over a dark shirt, red bandanna around neck, and fingerless gloves. Jumping mid-air with raw punk-karaoke adrenaline while gripping a retro microphone. Dark concert stage with strobing cyan and green laser lights, smoke blasts, 8k, Octane render --ar 1:1 --stylize 300 --v 6.1
```

#### Avatar Head (`taitetu-head.webp`):
```text
Close-up 3D avatar head bust of Taitetú the wild boar, punk mohawk, playful tusks, red bandanna, roaring energetic grin into a microphone, electric cyan and lime rim lighting, dark background, 3D collectible toy style, 8k --ar 1:1 --stylize 250 --v 6.1
```

---

### 10. PERECHOLA — The Queen of Slow Power Ballads
* **Tagline**: *"Sin apuro, reina."*
* **Accent Color**: Electric Lime (`#A3E635`)

#### Full Hero (`laperechola-hero.webp`):
```text
Full-body 3D stylized character render of "Perechola", an elegant, slow-moving three-toed sloth lady dressed as an authentic Bolivian Chola Paceña. Proudly wearing a miniature brown bowler hat (bombín) tilted gracefully on her head, an ornate embroidered silk manta (shawl) in emerald lime and gold over a tiered velvet pollera skirt, dangling filigree earrings. Claws gently wrapped around a vintage 1950s stand microphone, delivering an emotional power ballad with closed eyes and graceful smile. Dark grand theater stage with golden and emerald lime spotlights, falling sparkles, 3D vinyl art toy style, 8k --ar 1:1 --stylize 300 --v 6.1
```

#### Avatar Head (`laperechola-head.webp`):
```text
Close-up 3D avatar bust of Perechola the sloth, iconic Chola Paceña bowler hat, intricate emerald shawl collar, sparkling filigree earring, serene singing expression, microphone stand in foreground, soft emerald and gold rim lighting, dark background, 3D stylized render --ar 1:1 --stylize 250 --v 6.1
```

---

## 3. Key Environment & Social Scenes

---

### 3.1 `crew.webp` / `crew-lineup.webp` — Full Squad Lineup
* **Placement**: Landing page hero, mobile app onboarding, leaderboard banner.
* **Aspect Ratio**: `16:9`
* **Prompt**:
```text
Wide epic 3D group render of the entire KARABOL mascot crew standing together on an illuminated concert stage: Karaboy in center with microphone, Capi the capybara lounging with shades, Alpacho the alpaca in aguayo scarf, Supay in Diablada mask, Perechola the chola sloth, Taitetú the rocker boar, Jucumari bear, Paraba macaw, Cambita diva, and El Sombrero. Stylized 3D vinyl collectible toy aesthetic, dynamic heroic poses, confetti rain falling, laser light beams in electric lime green, magenta, and cyan, thick stage smoke haze, cinematic wide angle shot, Unreal Engine 5 render, 8k --ar 16:9 --stylize 350 --v 6.1
```

---

### 3.2 `houseparty.webp` — Crowd & Bar Atmosphere
* **Placement**: Landing page venue features, mobile table join background.
* **Aspect Ratio**: `16:9`
* **Prompt**:
```text
Cinematic wide 3D render of a packed, vibrant modern Bolivian karaoke bar and lounge at night. Groups of joyful diverse friends sitting at sleek wooden tables with cocktails and beer buckets, singing and cheering together. On the main stage in the background, a singer is performing under dramatic purple and magenta spotlights while giant TV screens display scrolling karaoke lyrics. Warm table lamps, ambient neon signs on dark brick walls, electric social party atmosphere, stylized 3D environment, rich textures, volumetric neon lighting, 8k --ar 16:9 --stylize 250 --v 6.1
```

---

### 3.3 `standoff.webp` — 1v1 Battle Showdown
* **Placement**: Mobile Battle Screen (Sing-off & Voting arena).
* **Aspect Ratio**: `16:9`
* **Prompt**:
```text
Dramatic 3D split-screen versus battle scene for karaoke competition. On the left side, an energetic singer glowing under intense neon magenta lighting; on the right side, an intense challenger singer glowing under electric cyan and lime lighting. Both singing aggressively into wireless microphones facing each other in profile. In the center, a vertical dividing streak of electric lightning sparks and energy distortion. Dark arena background with cheering crowd silhouettes, high-stakes competition atmosphere, stylized 3D character art, 8k --ar 16:9 --stylize 300 --v 6.1
```

---

### 3.4 `stage-wide.webp` — TV Stage Board Default Backdrop
* **Placement**: TV Stage board container (`/board?venue=moe`).
* **Aspect Ratio**: `16:9`
* **Prompt**:
```text
Ultra-wide empty professional concert karaoke stage, glossy dark reflective floor reflecting vivid neon lights. Two vintage chrome microphones on stands at center stage bathed in dramatic crossing spotlights of electric lime and hot magenta. Volumetric haze and smoke machine fog rolling across the stage floor. In the background, a massive dark curved LED wall with subtle ambient particle glow. Cinematic 8k, Octane render, moody photorealistic lighting on stylized stage architecture --ar 16:9 --stylize 200 --v 6.1
```

---

## 4. Asset File Specifications & Deployment Paths

| File Name | Resolution | Format | Target Repository Paths |
| :--- | :--- | :--- | :--- |
| `logo.webp` | 1024×576 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/venue-panel/src/assets/`, `apps/landing/public/assets/` |
| `karaboy-hero.webp` | 1024×1024 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/landing/public/assets/` |
| `karaboy-face.webp` | 512×512 | WebP (q85) | `apps/mobile/assets/karabol/` |
| `capi-hero.webp` | 1024×1024 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/venue-panel/src/assets/`, `apps/landing/public/assets/` |
| `capi-head.webp` | 512×512 | WebP (q85) | `apps/mobile/assets/karabol/` |
| `elsombrero-hero.webp` | 1024×1024 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/landing/public/assets/` |
| `elsombrero-head.webp` | 512×512 | WebP (q85) | `apps/mobile/assets/karabol/` |
| `cambita-hero.webp` | 1024×1024 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/landing/public/assets/` |
| `alpacho-hero.webp` | 1024×1024 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/landing/public/assets/` |
| `diablada-hero.webp` | 1024×1024 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/landing/public/assets/` |
| `bear-hero.webp` / `jucumari-hero.webp` | 1024×1024 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/landing/public/assets/` |
| `paraba-hero.webp` | 1024×1024 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/landing/public/assets/` |
| `taitetu-hero.webp` | 1024×1024 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/landing/public/assets/` |
| `taitetu-head.webp` | 512×512 | WebP (q85) | `apps/mobile/assets/karabol/` |
| `laperechola-hero.webp` | 1024×1024 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/landing/public/assets/` |
| `laperechola-head.webp` | 512×512 | WebP (q85) | `apps/mobile/assets/karabol/` |
| `crew.webp` / `crew-lineup.webp` | 1920×1080 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/landing/public/assets/`, `apps/venue-panel/src/assets/` |
| `houseparty.webp` | 1920×1080 | WebP (q85) | `apps/mobile/assets/karabol/`, `apps/landing/public/assets/` |
| `standoff.webp` | 1920×1080 | WebP (q85) | `apps/mobile/assets/karabol/` |
| `stage-wide.webp` | 1920×1080 | WebP (q85) | `apps/venue-panel/src/assets/` |
| `rei-de-la-noche.webp` | 512×512 | WebP (q85) | `apps/mobile/assets/karabol/` |
| `reina-de-la-noche.webp` | 512×512 | WebP (q85) | `apps/mobile/assets/karabol/` |
