# What Reelhaul runs in on an Umbrel: Python, and ffmpeg so that it can play every film.
# ffmpeg and the drivers of the video chip are Alpine's own packages, unchanged. The code of Reelhaul is not in here.
FROM python:3.13-alpine@sha256:8451adc2cf05f2fb0c76ef80e3a9f9b6866b1d20137f6d39e9dc955c41cb7f56
RUN apk add --no-cache ffmpeg \
    && if [ "$(uname -m)" = x86_64 ]; then apk add --no-cache intel-media-driver libva-intel-driver mesa-va-gallium; fi
