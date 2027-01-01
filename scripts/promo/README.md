# TV invitation spot

Source of `apps/venue-panel/src/assets/promo.mp4` (1920x1080, 15 s, 30 fps). The QR card at
x=1400, y=170, 460x740 is part of the video (`qr-join.png` opens
https://moe.clubemkt.digital/app?slug=moetaberna), and `PromoSpot.tsx` draws the live
card exactly over it on the TV. The video has no audio track.
Needs Playwright (Chromium) and ffmpeg. From this folder:

    node render.mjs
    ffmpeg -framerate 30 -i frames/%03d.jpg \
      -an -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p -t 15 \
      -movflags +faststart promo-new.mp4

`node render.mjs stills` saves one frame per scene.

While a song plays the TV shows five stills instead of the video
(`apps/venue-panel/src/assets/promo-still-1..5.webp`). Remake them whenever the video changes:

    i=1; for t in 1.6 4.6 7.6 10.6 13.6; do
      ffmpeg -y -ss $t -i ../../apps/venue-panel/src/assets/promo.mp4 -frames:v 1 \
        -c:v libwebp -quality 82 ../../apps/venue-panel/src/assets/promo-still-$i.webp
      i=$((i+1))
    done
