import json
from urllib.parse import urlparse
import httpx
import websockets
from fastapi import APIRouter, WebSocket, WebSocketDisconnect, HTTPException
from backend.core.config import settings

router = APIRouter()

def _is_valid_upstox_ws_url(url: str) -> bool:
    parsed = urlparse(url)
    host = (parsed.hostname or "").lower()
    return parsed.scheme == "wss" and (host == "upstox.com" or host.endswith(".upstox.com"))

async def get_portfolio_stream_url(authorization: str) -> str:
    """Fetch the authorized WebSocket URL for Portfolio Stream"""
    headers = {
        "Api-Version": "2.0",
        "Authorization": authorization,
        "Accept": "application/json"
    }
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.UPSTOX_API_BASE_URL}/portfolio/stream-feed/authorize",
            headers=headers
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail="Failed to authorize Upstox portfolio stream")
        data = response.json()
        ws_url = data.get("data", {}).get("authorizedRedirectUri", "")
        if not ws_url or not _is_valid_upstox_ws_url(ws_url):
            raise HTTPException(status_code=502, detail="Invalid upstream WebSocket redirect URI")
        return ws_url

@router.websocket("/ws/portfolio")
async def portfolio_websocket(websocket: WebSocket, token: str):
    """WebSocket endpoint for authenticated clients to listen to live Order Updates."""
    if not token or not token.startswith("Bearer "):
        await websocket.close(code=1008, reason="Authentication required")
        return
    try:
        upstox_ws_url = await get_portfolio_stream_url(token)
    except HTTPException:
        await websocket.close(code=1008, reason="Authorization failed")
        return

    await websocket.accept()
    try:
        async with websockets.connect(upstox_ws_url) as upstox_ws:
            while True:
                message = await upstox_ws.recv()
                parsed_message = json.loads(message)
                await websocket.send_json(parsed_message)
    except WebSocketDisconnect:
        print("[Portfolio WS] Client disconnected")
    except Exception:
        print("[Portfolio WS] Upstream stream error")
        try:
            await websocket.close(code=1011, reason="Upstream portfolio stream error")
        except Exception:
            pass
