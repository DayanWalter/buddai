#!/usr/bin/env python3
"""
Download YouTube transcripts into data/transcripts/{video_id}.json (+ .txt).

Usage:
  python3 scripts/download-transcripts.py RdAKXJlMIZM
  python3 scripts/download-transcripts.py ID1 ID2
  bun run transcript:download -- RdAKXJlMIZM
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

try:
    from youtube_transcript_api import (
        NoTranscriptFound,
        TranscriptsDisabled,
        YouTubeTranscriptApi,
    )
except ImportError:
    print("youtube-transcript-api missing. Run: pip3 install -r requirements.txt")
    raise

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_OUT = ROOT / "data" / "transcripts"


def normalize_video_id(raw: str) -> str:
    video_id = re.sub(r".*[?&]v=", "", raw.strip()).split("&")[0]
    video_id = video_id.split("/")[-1]
    return video_id


def fetch_transcript(video_id: str, languages: list[str]) -> dict | None:
    try:
        api = YouTubeTranscriptApi()
        transcript = api.fetch(video_id, languages=languages)
        snippets = transcript.snippets
        segments = [
            {
                "text": snippet.text,
                "start": snippet.start,
                "duration": snippet.duration,
            }
            for snippet in snippets
        ]
        full_text = " ".join(snippet.text for snippet in snippets)
        return {
            "video_id": video_id,
            "language": transcript.language_code,
            "is_generated": transcript.is_generated,
            "segments": segments,
            "text": full_text,
        }
    except TranscriptsDisabled:
        print(f"  [skip] Transcripts disabled for {video_id}")
    except NoTranscriptFound:
        print(f"  [skip] No transcript found for {video_id}")
    except Exception as e:
        print(f"  [error] {video_id}: {e}")
    return None


def save_transcript(transcript: dict, output_dir: Path) -> Path:
    output_dir.mkdir(parents=True, exist_ok=True)
    video_id = transcript["video_id"]

    json_path = output_dir / f"{video_id}.json"
    with json_path.open("w", encoding="utf-8") as f:
        json.dump(transcript, f, indent=2, ensure_ascii=False)

    txt_path = output_dir / f"{video_id}.txt"
    with txt_path.open("w", encoding="utf-8") as f:
        f.write(f"Video ID: {video_id}\n")
        f.write(f"URL: https://www.youtube.com/watch?v={video_id}\n")
        f.write(
            f"Language: {transcript['language']} "
            f"(auto-generated: {transcript['is_generated']})\n"
        )
        f.write("\n--- TRANSCRIPT ---\n\n")
        f.write(transcript["text"])

    return json_path


def download_transcripts(
    video_ids: list[str],
    output_dir: Path = DEFAULT_OUT,
    languages: list[str] | None = None,
) -> dict:
    languages = languages or ["en"]
    success, skipped = 0, 0
    results = []

    print(f"Downloading {len(video_ids)} transcript(s)...")
    print(f"Output: {output_dir}\n")

    for i, raw in enumerate(video_ids, 1):
        video_id = normalize_video_id(raw)
        print(f"[{i}/{len(video_ids)}] {video_id}")

        transcript = fetch_transcript(video_id, languages)
        if transcript:
            path = save_transcript(transcript, output_dir)
            print(f"  saved: {path}")
            print(
                f"  {len(transcript['text'])} chars, "
                f"{len(transcript['segments'])} segments"
            )
            results.append(
                {
                    "video_id": video_id,
                    "status": "success",
                    "path": str(path),
                    "length": len(transcript["text"]),
                }
            )
            success += 1
        else:
            results.append({"video_id": video_id, "status": "failed"})
            skipped += 1
        print()

    print(f"Done. {success} saved, {skipped} skipped")
    return {
        "success": success,
        "skipped": skipped,
        "results": results,
        "output_dir": str(output_dir),
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Download YouTube transcripts into data/transcripts/"
    )
    parser.add_argument(
        "video_ids",
        nargs="+",
        help="YouTube video ID(s) or watch URLs",
    )
    parser.add_argument(
        "-o",
        "--output-dir",
        type=Path,
        default=DEFAULT_OUT,
        help=f"Output directory (default: {DEFAULT_OUT})",
    )
    parser.add_argument(
        "-l",
        "--languages",
        nargs="+",
        default=["en"],
        help="Preferred caption languages (default: en)",
    )
    args = parser.parse_args()

    result = download_transcripts(
        video_ids=args.video_ids,
        output_dir=args.output_dir,
        languages=args.languages,
    )
    return 0 if result["skipped"] == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
