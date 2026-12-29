# Beam scan sounds

Original synthesized Beam cues from the Field Note 29 edit, isolated before the
soundtrack was mixed. The raw files are 48 kHz stereo, signed 16-bit PCM,
little-endian, left/right interleaved with no header.

- `accepted.pcm`: 116 ms, first high scanner cue (7.05 s in the edit).
- `excess.pcm`: 265 ms, low scanner cue (12.30 s in the edit).

The WAV master and app samples share the same scanner synthesis and output
saturation; no music, scene audio, or third-party samples are included. Beam
packs the originals into a local JS module and adjusts playback gain without
altering the files.

Contributor and offline source builds continue to use these first-party cues.
The official hosted release may incorporate separately licensed, processed UI
feedback as part of its application build. Those inputs are not part of this
repository or covered by Beam's source licence, and are not offered as sound
files for reuse. The build checks input identity and packages playback without
a separate audio asset endpoint; it does not claim to prevent recording or
inspection of client-side playback data.
