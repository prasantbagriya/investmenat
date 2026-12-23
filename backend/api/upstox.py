from urllib.parse import quote
from fastapi import APIRouter, Depends, HTTPException, Header, Query
import httpx
from pydantic import BaseModel, Field
from backend.core.config import settings
from typing import Literal, Optional

router = APIRouter()

ALLOWED_INFO_TYPES = {"gainers", "losers", "52week_high", "52week_low", "volume_shockers"}
ALLOWED_INTERVALS = {"1minute", "30minute", "day", "week", "month"}

def _safe_seg(val: str) -> str:
    return quote(val.strip(), safe="")

def get_upstox_headers(authorization: str = Header(...)):
    """Dependency to extract and validate the authorization token"""
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(status_code=401, detail="Missing or invalid authorization token")
    return {
        "Api-Version": "2.0",
        "Authorization": authorization,
        "Accept": "application/json"
    }

class OrderRequest(BaseModel):
    quantity: int = Field(gt=0)
    product: Literal["D", "I", "CO", "BO", "AMO"]
    validity: Literal["DAY", "IOC"]
    price: float = Field(ge=0)
    tag: Optional[str] = Field(default=None, max_length=64)
    instrument_token: str = Field(min_length=1, max_length=64)
    order_type: Literal["MARKET", "LIMIT", "SL", "SL-M"]
    transaction_type: Literal["BUY", "SELL"]
    disclosed_quantity: int = Field(default=0, ge=0)
    trigger_price: float = Field(default=0, ge=0)
    is_amo: bool = False

@router.get("/profile")
async def get_profile(headers: dict = Depends(get_upstox_headers)):
    async with httpx.AsyncClient() as client:
        response = await client.get(f"{settings.UPSTOX_API_BASE_URL}/user/profile", headers=headers)
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail=response.text)
        return response.json()

@router.get("/funds")
async def get_funds(headers: dict = Depends(get_upstox_headers)):
    async with httpx.AsyncClient() as client:
        response = await client.get(f"{settings.UPSTOX_API_BASE_URL}/user/get-funds-and-margin", headers=headers)
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail=response.text)
        return response.json()

@router.get("/holdings")
async def get_holdings(headers: dict = Depends(get_upstox_headers)):
    async with httpx.AsyncClient() as client:
        response = await client.get(f"{settings.UPSTOX_API_BASE_URL}/portfolio/long-term-holdings", headers=headers)
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail=response.text)
        return response.json()

@router.get("/positions")
async def get_positions(headers: dict = Depends(get_upstox_headers)):
    async with httpx.AsyncClient() as client:
        response = await client.get(f"{settings.UPSTOX_API_BASE_URL}/portfolio/short-term-positions", headers=headers)
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail=response.text)
        return response.json()

@router.get("/orders")
async def get_orders(headers: dict = Depends(get_upstox_headers)):
    async with httpx.AsyncClient() as client:
        response = await client.get(f"{settings.UPSTOX_API_BASE_URL}/order/retrieve-all", headers=headers)
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail=response.text)
        return response.json()

@router.post("/order/place")
async def place_order(order: OrderRequest, headers: dict = Depends(get_upstox_headers)):
    headers["Content-Type"] = "application/json"
    async with httpx.AsyncClient() as client:
        response = await client.post(
            f"{settings.UPSTOX_API_BASE_URL}/order/place", 
            headers=headers,
            json=order.model_dump()
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail=response.text)
        return response.json()

@router.get("/market-quote")
async def get_market_quote(symbol: str, headers: dict = Depends(get_upstox_headers)):
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.UPSTOX_API_BASE_URL}/market-quote/quotes",
            params={"instrument_key": symbol},
            headers=headers
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail="Upstox quote request failed")
        return response.json()

@router.get("/option-chain")
async def get_option_chain(instrument_key: str, expiry_date: str, headers: dict = Depends(get_upstox_headers)):
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.UPSTOX_API_BASE_URL}/option/chain",
            params={"instrument_key": instrument_key, "expiry_date": expiry_date},
            headers=headers
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail="Upstox option chain request failed")
        return response.json()

@router.get("/historical-data")
async def get_historical_data(
    instrument_key: str, 
    interval: Optional[str] = None, 
    to_date: Optional[str] = None, 
    from_date: Optional[str] = None, 
    headers: dict = Depends(get_upstox_headers)
):
    safe_key = _safe_seg(instrument_key)
    async with httpx.AsyncClient(timeout=10.0) as client:
        if interval and to_date and from_date:
            if interval not in ALLOWED_INTERVALS:
                raise HTTPException(status_code=400, detail="Invalid interval")
            url = f"{settings.UPSTOX_API_BASE_URL}/historical-candle/{safe_key}/{_safe_seg(interval)}/{_safe_seg(to_date)}/{_safe_seg(from_date)}"
        else:
            url = f"{settings.UPSTOX_API_BASE_URL}/historical-candle/intraday/{safe_key}/1minute"
            
        response = await client.get(url, headers=headers)
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail="Upstox historical data request failed")
        return response.json()

@router.get("/fundamentals")
async def get_fundamentals(
    symbol: str = Query(..., description="Instrument key e.g. NSE_EQ|INE002A01018"),
    headers: dict = Depends(get_upstox_headers)
):
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.UPSTOX_API_BASE_URL}/market-quote/quotes",
            params={"instrument_key": symbol},
            headers=headers
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail="Upstox fundamentals request failed")
        return response.json()

@router.get("/trade-pnl")
async def get_trade_pnl(
    segment: str = Query("EQ", description="Segment: EQ, FO, COM, etc."),
    financial_year: str = Query("2425"),
    from_date: Optional[str] = None,
    to_date: Optional[str] = None,
    headers: dict = Depends(get_upstox_headers)
):
    qp = {"segment": segment, "financial_year": financial_year}
    if from_date:
        qp["from_date"] = from_date
    if to_date:
        qp["to_date"] = to_date
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.UPSTOX_API_BASE_URL}/trade/profit-loss/data",
            params=qp,
            headers=headers
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail="Upstox trade PnL request failed")
        return response.json()

@router.get("/trade-pnl-charges")
async def get_trade_pnl_charges(
    segment: str = Query("EQ"),
    financial_year: str = Query("2425"),
    headers: dict = Depends(get_upstox_headers)
):
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.UPSTOX_API_BASE_URL}/trade/profit-loss/charges",
            params={"segment": segment, "financial_year": financial_year},
            headers=headers
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail="Upstox charges request failed")
        return response.json()

@router.get("/market-info")
async def get_market_info(
    info_type: str = Query("gainers", description="gainers | losers | 52week_high | 52week_low | volume_shockers"),
    data_type: str = Query("cash_leaders"),
    headers: dict = Depends(get_upstox_headers)
):
    if info_type not in ALLOWED_INFO_TYPES:
        raise HTTPException(status_code=400, detail="Unsupported info_type")
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.UPSTOX_API_BASE_URL}/market-information/{_safe_seg(info_type)}",
            params={"data_type": data_type},
            headers=headers
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail="Upstox market info request failed")
        return response.json()

@router.get("/ltp")
async def get_ltp(
    instrument_key: str = Query(..., description="Comma-separated instrument keys"),
    headers: dict = Depends(get_upstox_headers)
):
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.UPSTOX_API_BASE_URL}/market-quote/ltp",
            params={"instrument_key": instrument_key},
            headers=headers
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail="Upstox LTP request failed")
        return response.json()

@router.get("/gtt-orders")
async def get_gtt_orders(headers: dict = Depends(get_upstox_headers)):
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.UPSTOX_API_BASE_URL}/order/gtt/list",
            headers=headers
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail="Upstox GTT list request failed")
        return response.json()

@router.get("/brokerage")
async def get_brokerage(
    instrument_key: str,
    quantity: int = Query(..., gt=0),
    product: str = Query("D"),
    transaction_type: str = Query("BUY"),
    price: float = Query(0, ge=0),
    headers: dict = Depends(get_upstox_headers)
):
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.UPSTOX_API_BASE_URL}/charges/brokerage",
            params={
                "instrument_token": instrument_key,
                "quantity": quantity,
                "product": product,
                "transaction_type": transaction_type,
                "price": price,
            },
            headers=headers
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail="Upstox brokerage request failed")
        return response.json()

@router.get("/option-expiry")
async def get_option_expiry(
    instrument_key: str,
    headers: dict = Depends(get_upstox_headers)
):
    async with httpx.AsyncClient(timeout=10.0) as client:
        response = await client.get(
            f"{settings.UPSTOX_API_BASE_URL}/option/contract",
            params={"instrument_key": instrument_key},
            headers=headers
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail="Upstox option expiry request failed")
        return response.json()

# ─────────────────────────────────────────────────────────────────
# MARGIN CALCULATOR — Calculate margin for order before placing
# ─────────────────────────────────────────────────────────────────
class MarginRequest(BaseModel):
    orders: list

@router.post("/margin")
async def calculate_margin(
    body: MarginRequest,
    headers: dict = Depends(get_upstox_headers)
):
    headers["Content-Type"] = "application/json"
    async with httpx.AsyncClient() as client:
        response = await client.post(
            f"{settings.UPSTOX_API_BASE_URL}/charges/margin",
            headers=headers,
            json=body.model_dump()
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail=response.text)
        return response.json()

# ─────────────────────────────────────────────────────────────────
# POSITION CONVERSION — Convert Intraday to Delivery (MIS→CNC)
# ─────────────────────────────────────────────────────────────────
class ConvertPositionRequest(BaseModel):
    instrument_token: str
    transaction_type: str   # BUY or SELL
    quantity: int
    old_product: str        # "D" (delivery) or "I" (intraday)
    new_product: str

@router.put("/positions/convert")
async def convert_position(
    body: ConvertPositionRequest,
    headers: dict = Depends(get_upstox_headers)
):
    headers["Content-Type"] = "application/json"
    async with httpx.AsyncClient() as client:
        response = await client.put(
            f"{settings.UPSTOX_API_BASE_URL}/portfolio/convert-position",
            headers=headers,
            json=body.model_dump()
        )
        if response.status_code != 200:
            raise HTTPException(status_code=response.status_code, detail=response.text)
        return response.json()

