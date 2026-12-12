# Feishu document bridge contract

This contract is for the second-stage Feishu-side bridge implementation.

## Endpoint

`POST /documents`

The MCP Worker sends requests to `FEISHU_WORKER_URL + "/documents"`.

## Authentication

Require the existing bridge authentication header:

`x-bridge-key: <BRIDGE_API_KEY>`

Do not expose or log the key.

## Request body

```json
{
  "title": "视频原始标题",
  "content_markdown": "# 视频原始标题\n\n## 一、原始文案\n...",
  "source": "short_video_analysis",
  "metadata": {
    "video_url": "https://...",
    "category": "晒过程",
    "primary_script_structure": "揭秘型",
    "auxiliary_script_structures": ["推荐型"],
    "viral_element": "人群"
  }
}
```

### Requirements

- Create a new Feishu document and write the complete `content_markdown` body into it.
- The document body is the source of truth for the full analysis.
- Preserve the `原始文案` section exactly as received. Do not normalize punctuation, whitespace, line breaks, or suspected speech-recognition errors.
- Preserve Markdown heading hierarchy, paragraphs, lists, blockquotes, and tables where supported by the Feishu document API.
- Do not write to the legacy Bitable `/records` endpoint or modify the Bitable table.
- Metadata may be stored as document metadata or a compact header, but must not replace or truncate the document body.
- Do not silently truncate oversized documents. Return a clear error if the Feishu API imposes a content limit.
- If document creation succeeds but content writing fails, return an error that includes the created document ID when available, so the operation can be reconciled instead of blindly creating duplicates.

## Success response

Return HTTP 200 and JSON:

```json
{
  "success": true,
  "document_id": "doccnxxxxxxxx",
  "document_url": "https://...",
  "title": "视频原始标题"
}
```

The MCP Worker treats `success: true` as the only success signal and returns the document URL and ID to the caller.

## Error response

Return a non-2xx status and JSON:

```json
{
  "success": false,
  "message": "Human-readable failure reason",
  "document_id": "doccnxxxxxxxx"
}
```

Only include `document_id` if a document was actually created.

## Idempotency and duplicate protection

The initial implementation should accept an optional `request_id` in a future-compatible way. Until an idempotency store is implemented, do not claim duplicate protection. The caller must not retry automatically after an ambiguous timeout without checking whether a document was already created.

## Scope

This bridge is for creating Feishu documents for short-video analysis. Weekly resource integration and weekly reports remain separate future areas and are not part of this endpoint.
