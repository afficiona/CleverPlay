# AI Video-to-Level Feature: Requirements

## Goal

Build an AI-powered feature that turns a video into a playable game level.

## Requirements

1. **Video input**
   - The user uploads a video snippet.
   - If feasible, the user can also provide a YouTube URL instead of uploading a file.

2. **Content understanding**
   - The AI analyzes the video and understands its content.

3. **Level generation**
   - The AI generates the basis of a game level from that understanding.

## Open questions

- Maximum accepted video length and file size for uploads.
- Whether YouTube URL input is supported at launch, or only after file upload works.
- Which AI capabilities analyze the video (for example, frame sampling with a vision model, transcript extraction, or both).
- The output format of a generated level, so it can load into the existing CleverPlay level editor.
