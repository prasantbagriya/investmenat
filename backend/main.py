import os
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from backend.core.config import settings
from backend.api import upstox, websocket_portfolio, websocket_market

IS_PROD = os.getenv("ENV", os.getenv("NODE_ENV", "development")).lower() == "production"

app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    docs_url=None if IS_PROD else "/docs",
    redoc_url=None if IS_PROD else "/redoc",
    openapi_url=None if IS_PROD else "/openapi.json",
)

raw_origins = os.getenv("ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000,http://localhost:5173")
allowed_origins = [o.strip() for o in raw_origins.split(",") if o.strip() and o.strip() != "*"]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization"],
)

# Mount Routers
app.include_router(upstox.router, prefix=f"{settings.API_V1_STR}/upstox", tags=["upstox"])
app.include_router(websocket_portfolio.router, prefix=f"{settings.API_V1_STR}", tags=["websocket", "portfolio"])
app.include_router(websocket_market.router, prefix=f"{settings.API_V1_STR}", tags=["websocket", "market"])

@app.get("/")
async def root():
    return {"message": "Welcome to the InvestMant Trading Backend API", "version": settings.VERSION}
