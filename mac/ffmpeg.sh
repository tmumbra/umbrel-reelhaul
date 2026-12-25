#!/bin/sh
# Builds ffmpeg for the player: it repackages a video for the Mac and the TV without converting the picture.
# It also opens the live streams the user adds, and makes the small pictures over the timeline.
# It reads music and audiobooks too, and old kinds of video. For a series it draws the sound, to find the tune that every episode shares.
# Only parts that may be shared freely (LGPL); Apple's own frameworks do the audio and any needed video work.
set -e
cd "$(dirname "$0")"
. ./chip.sh
[ -f "$tools/ffmpeg" ] && exit 0
mkdir -p "$tools"
# An Intel ffmpeg is built on any Mac. It goes without hand-written speedups: it mostly copies, and Apple's frameworks do the rest.
[ "$CHIP" = x86_64 ] && cross="--enable-cross-compile --disable-x86asm" || cross=""
# ffmpeg cannot be built in a folder whose path has a space, so it is built in a temporary one.
work=$(mktemp -d /tmp/reelhaul-ffmpeg.XXXXXX)
tar xJf build/loaded/ffmpeg-9.1.tar.xz -C "$work"
(cd "$work/ffmpeg-9.1" && ./configure --arch="$CHIP" --target-os=darwin $cross \
    --cc="clang -arch $CHIP -mmacosx-version-min=12.0" --extra-ldflags="-arch $CHIP -mmacosx-version-min=12.0" \
    --disable-everything --disable-autodetect --disable-doc --disable-ffplay --disable-ffprobe --enable-network --enable-securetransport \
    --disable-debug --enable-audiotoolbox --enable-videotoolbox --enable-zlib \
    --enable-protocol=file,pipe,tcp,tls,http,https,crypto --enable-demuxer=matroska,mov,avi,mpegts,mpegps,flv,srt,ass,webvtt,hls,aac \
    --enable-demuxer=wv,dsf,mp3,flac,ogg,wav,w64,aiff,ape,asf,rm,ac3,image2,image_jpeg_pipe,image_png_pipe,image_webp_pipe \
    --enable-muxer=flac,null,pcm_s16le,hls,mp4,mov,webvtt,mpegts,image2,rawvideo,ipod --enable-bsf=h264_mp4toannexb,hevc_mp4toannexb,aac_adtstoasc,extract_extradata \
    --enable-parser=h264,hevc,aac,ac3,mpegaudio,dca,av1,vp9,vp8,flac,opus,vorbis,mpeg4video,mpegvideo,vc1,h263,mjpeg,png,rv34 \
    --enable-decoder=aac,ac3,eac3,dca,mp3,mp2,flac,opus,vorbis,truehd,pcm_s16le,pcm_s24le,subrip,ass,ssa,webvtt,mov_text,text \
    --enable-decoder=h264,hevc,mpeg4,mpeg2video,vc1,av1,vp9 \
    --enable-decoder=mjpeg,png,webp,alac,ape,wmav1,wmav2,wmapro,wmalossless,pcm_s16be,pcm_s24be,pcm_s32le,pcm_f32le,pcm_u8,dsd_lsbf,dsd_msbf,dsd_lsbf_planar,dsd_msbf_planar,wavpack,pcm_alaw,pcm_mulaw \
    --enable-decoder=mpeg1video,vp8,vp6,vp6f,flv,h263,h263i,h263p,wmv1,wmv2,wmv3,msmpeg4v1,msmpeg4v2,msmpeg4v3,theora,rv10,rv20,rv30,rv40,svq1,svq3 \
    --enable-decoder=aac_latm,mp1,mlp,tta,tak,mpc7,mpc8,shorten,als,dst,atrac1,atrac3p,atrac9,wmavoice,g723_1,gsm,gsm_ms,truespeech,qdm2,qdmc,mace3,mace6,ima_adpcm,adpcm_ima_qt,adpcm_yamaha,adpcm_g722,adpcm_g726 \
    --enable-decoder=pcm_bluray,pcm_dvd,pcm_s32be,pcm_f32be,pcm_f64le,pcm_f64be,pcm_s8,pcm_s16le_planar,pcm_s24le_planar,pcm_s32le_planar,pcm_s16be_planar,pcm_u16le,pcm_u24le,pcm_lxf \
    --enable-demuxer=tta,tak,mpc,mpc8,shorten,iff,dts,dtshd,truehd,mlp,eac3,caf,au,amr,oma,aa,loas,rawvideo --enable-parser=mlp,aac_latm,tak,dvaudio,dolby_e,amr \
    --enable-decoder=cook,sipr,ra_144,ra_288,atrac3,amrnb,amrwb,adpcm_ms,adpcm_ima_wav,adpcm_swf,nellymoser,speex \
    --enable-encoder=aac,aac_at,flac,pcm_s16le,webvtt,h264_videotoolbox,mjpeg,rawvideo --enable-filter=ebur128,loudnorm,asetnsamples,pan,afade,volume,showspectrumpic,aformat,crop,aresample,scale,format,null,anull,copy,fps,tile,pad \
    >/dev/null && make -j8 ffmpeg >/dev/null)
strip -o "$tools/ffmpeg" "$work/ffmpeg-9.1/ffmpeg" && codesign --force --sign - "$tools/ffmpeg"
cp "$work/ffmpeg-9.1/COPYING.LGPLv2.1" "$tools/FFmpeg-license.txt"
rm -rf "$work"
