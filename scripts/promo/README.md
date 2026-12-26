# TV invitation spot

Source of `apps/venue-panel/src/assets/promo.mp4` (1920x1080, 15 s, 30 fps). The strip at
x=1400, y=170, 460x740 stays clear for the live QR card drawn by `PromoSpot.tsx`.
Needs Playwright (Chromium) and ffmpeg. From this folder:

    node render.mjs
    ffmpeg -framerate 30 -i frames/%03d.jpg -i ../../apps/venue-panel/src/assets/promo.mp4 \
      -map 0:v -map 1:a -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p -c:a copy -t 15 \
      -movflags +faststart promo-new.mp4

`node render.mjs stills` saves one frame per scene. The audio is carried over from the current file.
