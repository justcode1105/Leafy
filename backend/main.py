import os
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv
import json
from fastapi import HTTPException
import random
import httpx
from typing import List, Dict, Any, Optional
from datetime import datetime
from pydantic import BaseModel
from pathlib import Path

# Import the logic from your other service files
from gemini_service import fetch_herb_info, model
from ml_service import predict_herb_from_image
from herb_database import herb_database
from price_scraper import scrape_prices

# Load environment variables from the .env file
load_dotenv(Path(__file__).with_name('.env'))

app = FastAPI(title="Leafy API")
weather_cache = {}

# ==================== DATA MODELS ====================


class Plant(BaseModel):
    id: str
    name: str
    variety: Optional[str] = None
    planting_date: str
    expected_harvest: Optional[str] = None
    status: str = "growing"
    notes: Optional[str] = None
    image_url: Optional[str] = None


class Garden(BaseModel):
    id: str
    name: str
    plotType: str = "ground"
    rows: int = 3
    cols: int = 3
    plants: List[Dict[str, Any]] = []


class GardenState(BaseModel):
    activeGardenIndex: int = 0
    gardens: List[Garden]


class ChatRequest(BaseModel):
    message: str
    language: str = "en"
    userName: Optional[str] = None


# ==================== IN-MEMORY STORAGE ====================
# This will reset on server restart - for production, use a database
GARDENS = []
USER_PROFILE = {}

# ==================== CORS CONFIGURATION ====================

# Security: Restrict CORS to your React frontend URL
app.add_middleware(
    CORSMiddleware,
    allow_origins=list({
        os.getenv("FRONTEND_URL", "http://localhost:3000"),
        "http://localhost:3000",
        "http://localhost:5173",
        "http://localhost:5174",
        "http://localhost:4173",
        "http://192.168.1.*",
        "http://192.168.0.*",
        "*"  # For testing only - remove in production
    }),
    allow_credentials=True,
    allow_methods=["*"],  # Allow all methods for garden operations
    allow_headers=["*"],
)

# ==================== WEATHER ENDPOINT ====================


@app.get("/api/weather")
async def get_weather(latitude: float = -17.8252, longitude: float = 31.0335):
    """Proxy weather requests so browser network restrictions do not break the widget."""
    params = {
        "latitude": latitude,
        "longitude": longitude,
        "current": "temperature_2m,relative_humidity_2m,precipitation,weather_code,wind_speed_10m,is_day",
        "daily": "weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max",
        "timezone": "auto",
        "forecast_days": 3,
    }
    try:
        async with httpx.AsyncClient(timeout=httpx.Timeout(8.0, connect=4.0)) as client:
            response = await client.get("https://api.open-meteo.com/v1/forecast", params=params)
            response.raise_for_status()
        weather_data = response.json()
        weather_cache["latest"] = weather_data
        return weather_data
    except (httpx.TimeoutException, httpx.RequestError) as error:
        if weather_cache.get("latest"):
            return weather_cache["latest"]
        return {"available": False, "message": "Live weather is temporarily unavailable"}


@app.post("/api/chat")
async def chat_with_ai(payload: ChatRequest):
    """Generate a practical gardening and herb-care answer using the existing Gemini API."""
    user_message = (payload.message or "").strip()
    if not user_message:
        raise HTTPException(status_code=400, detail="Message is required.")

    normalized_language = str(payload.language or "en").lower()
    if normalized_language == "nd":
        language_name = "Ndebele"
    elif normalized_language == "sh":
        language_name = "Shona"
    else:
        language_name = "English"

    user_name = payload.userName or "friend"
    prompt = (
        "You are Leafy AI, a helpful gardening and medicinal herb assistant for Southern Africa, especially for Zimbabwe. "
        f"Respond to the user in {language_name}. "
        "Give practical, local advice focused on artificial fertilisers and organic manure commonly used in Zimbabwe. "
        "Reference useful local options such as NPK, ammonium nitrate, urea, CAN, D compound, compost, cattle manure, poultry litter, goat manure, kraal manure, and well-rotted farmyard manure. "
        "Explain when to use each, how much to apply, how to apply without burning plants, how to combine organic and inorganic inputs, and how to match the feed to soil, crop stage, and weather conditions. "
        "Keep the answer friendly, practical, and concise. "
        "Use everyday language, mention local plant-care tips where helpful, and avoid saying you are an AI. "
        "Focus on herb care, growing, use, plant health, soil improvement, and manure/fertiliser recommendations relevant to Zimbabwean gardens and small farms. "
        f"The user's name is {user_name}. "
        f"User question: {user_message}"
    )

    try:
        response = await model.generate_content_async(prompt)
        reply = (response.text or "").strip(
        ) or "I’m here to help with your herb and garden question."
        return {"success": True, "reply": reply}
    except Exception as exc:
        error_text = str(exc)
        fallback = (
            "I’m currently having trouble reaching the garden assistant. "
            "Please try again in a moment or ask a simpler question."
        )
        if "429" in error_text or "ResourceExhausted" in error_text:
            fallback = (
                "The garden assistant is temporarily busy. Please try again in a little while."
            )
        return {"success": False, "reply": fallback}

# ==================== HERB ENDPOINTS ====================


@app.get("/api/herbs/search")
async def search_herbs(q: str = "", limit: int = 8):
    """Return fast local recommendations for the garden setup search."""
    if len(q.strip()) < 1:
        return {"success": True, "data": []}
    return {"success": True, "data": herb_database.search(q, limit)}


@app.get("/api/herbs/{scientific_name:path}")
async def get_herb_details(scientific_name: str):
    herb = herb_database.details(scientific_name)
    if not herb:
        raise HTTPException(status_code=404, detail="Herb not found")
    return {"success": True, "data": herb}


@app.get("/api/herb-prices")
async def get_herb_prices(query: str = ""):
    """Scrape configured Zimbabwean retailer pages for a herb's live price."""
    return await scrape_prices(query)

# ==================== GARDEN ENDPOINTS ====================


@app.get("/garden")
async def get_gardens():
    """Return all gardens in the current in-memory session."""
    return GARDENS


@app.post("/garden")
async def save_gardens(garden_data: dict):
    """Create or replace gardens from either a garden or garden state payload."""
    global GARDENS

    gardens = garden_data.get("gardens") if isinstance(
        garden_data, dict) else None
    if gardens is None:
        gardens = [garden_data]

    valid_gardens = [garden for garden in gardens if isinstance(
        garden, dict) and garden.get("id")]
    for garden in valid_gardens:
        existing_index = next((i for i, item in enumerate(
            GARDENS) if item["id"] == garden["id"]), None)
        if existing_index is None:
            GARDENS.append(garden)
        else:
            GARDENS[existing_index] = {**GARDENS[existing_index], **garden}

    return GARDENS


@app.get("/garden/{garden_id}")
async def get_garden(garden_id: str):
    garden = next((item for item in GARDENS if item["id"] == garden_id), None)
    if garden is None:
        raise HTTPException(status_code=404, detail="Garden not found")
    return garden


@app.put("/garden/{garden_id}")
async def update_garden(garden_id: str, garden_data: dict):
    """Update an entire garden"""
    global GARDENS

    # Find the garden
    garden_index = next((i for i, g in enumerate(
        GARDENS) if g["id"] == garden_id), None)
    if garden_index is None:
        raise HTTPException(status_code=404, detail="Garden not found")

    # Update the garden
    GARDENS[garden_index] = {
        **GARDENS[garden_index],
        **garden_data,
        "id": garden_id  # Preserve the ID
    }

    return {"message": "Garden updated successfully", "garden": GARDENS[garden_index]}

# Also fix the POST /garden/{garden_id}/plants endpoint to handle the plant data correctly


@app.post("/garden/{garden_id}/plants")
async def add_plant(garden_id: str, plant_data: dict):
    """Add a plant to a garden"""
    garden = next((g for g in GARDENS if g["id"] == garden_id), None)
    if not garden:
        raise HTTPException(status_code=404, detail="Garden not found")

    # Ensure plant has an ID
    if "id" not in plant_data or not plant_data["id"]:
        plant_data["id"] = f"plant-{len(garden['plants']) + 1}-{int(datetime.now().timestamp())}"

    garden["plants"].append(plant_data)
    return {"message": "Plant added successfully", "plant": plant_data}


@app.get("/user/profile")
async def get_profile():
    return {"success": True, "profile": USER_PROFILE}


@app.put("/user/profile")
async def update_profile(profile_data: dict):
    USER_PROFILE.update(profile_data)
    return {"success": True, "profile": USER_PROFILE}

# ==================== GROWING CONDITIONS ENDPOINTS ====================


@app.get("/growing-conditions/herb/{herb_id}")
async def get_growing_conditions(herb_id: int):
    """Get growing conditions for a herb from the database"""
    # Try to get from herb database
    herb_data = herb_database.details(str(herb_id)) if herb_database else None

    if herb_data and "growing_conditions" in herb_data:
        return herb_data["growing_conditions"]

    # Return default growing conditions if not found
    return {
        "herb_id": herb_id,
        "soil_type": "Well-drained soil",
        "ph_min": 6.0,
        "ph_max": 7.5,
        "temperature_min": 15,
        "temperature_max": 30,
        "watering_frequency": "Moderate"
    }

# ==================== TRIVIA ENDPOINT ====================


@app.get("/api/trivia")
async def get_trivia_question():
    # Random thematic angles to guarantee variety without hardcoding plant names
    categories = [
        "an indigenous Zimbabwean medicinal tree used for bark remedies",
        "a common wild herb brewed for herbal teas in Southern Africa",
        "a traditional fruit-bearing savanna plant native to Zimbabwe",
        "a wild succulent or leafy vegetable foraged during the rainy season",
        "a traditional plant used for steam inhalation or cold relief"
    ]

    random_category = random.choice(categories)
    seed_val = random.randint(1, 1000000)

    prompt = (
        f"Task ID {seed_val}: Choose a random and unique Southern African or Zimbabwean plant belonging to this category: '{random_category}'. "
        "Generate a simple, beginner-friendly multiple-choice trivia question about it. "
        "Return ONLY a valid JSON object using this exact structure, with no markdown code blocks: "
        '{"question": "...", "options": ["A", "B", "C", "D"], "answer": "The correct option string"}'
    )

    try:
        response = await model.generate_content_async(prompt)
        raw_text = response.text.strip()

        cleaned_text = raw_text
        if "```json" in cleaned_text:
            cleaned_text = cleaned_text.split(
                "```json")[1].split("```")[0].strip()
        elif "```" in cleaned_text:
            cleaned_text = cleaned_text.split("```")[1].split("```")[0].strip()

        trivia_data = json.loads(cleaned_text)
        return {"success": True, "data": trivia_data}

    except Exception as e:
        print(f"Trivia error: {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

# ==================== IDENTIFICATION ENDPOINT ====================


@app.post("/api/identify")
async def identify_herb(file: UploadFile = File(...), language: str = "en"):
    if not file.content_type or not file.content_type.startswith("image/"):
        raise HTTPException(
            status_code=400, detail="Invalid file type. Must be an image.")

    target_language = str(language or "en").lower()

    try:
        image_data = await file.read()
        prediction = await predict_herb_from_image(image_data, file.filename)
        if isinstance(prediction, dict):
            herb_name = prediction["name"]
            confidence = prediction.get("confidence")
        else:
            herb_name = prediction
            confidence = None

        try:
            benefits_info = await fetch_herb_info(herb_name, target_language)
        except Exception as ai_error:
            if "429" in str(ai_error) or "ResourceExhausted" in str(ai_error):
                if target_language == "nd":
                    benefits_info = f"Kutholwe njenge-{herb_name}. (Kugcinekelwe: ulwazi olunzulu lwe-AI luyaphumula ngenxa yemikhawulo yesikhathi esikhulu)."
                elif target_language == "sh":
                    benefits_info = f"Zivikanwe se{herb_name}. (Cherechedzo: Ruzivo rwakadzama rwe-AI rwuri kupumira nekuda kwehuwandu hwemazuva)."
                else:
                    benefits_info = f"Identified as {herb_name}. (Note: Detailed AI descriptions are temporarily resting due to high daily usage limits)."
            else:
                if target_language == "nd":
                    benefits_info = f"Kutholwe njenge-{herb_name}. Ulwazi olunzulu alutholakali okwamanje."
                elif target_language == "sh":
                    benefits_info = f"Zivikanwe se{herb_name}. Ruzivo rwakadzama haruzowanikwi parizvino."
                else:
                    benefits_info = f"Identified as {herb_name}. Detailed information is temporarily unavailable."

        local_record = herb_database.find_by_name(herb_name)

        return {
            "success": True,
            "data": {
                "herb": herb_name,
                "info": benefits_info,
                "image_url": local_record.get("image_url") if local_record else herb_database.image_for_name(herb_name),
                "scientific_name": local_record.get("scientific_name") if local_record else None,
                "confidence": confidence,
            }
        }

    except Exception as e:
        error_str = str(e) or f"{type(e).__name__}: detection failed"
        if "429" in error_str or "ResourceExhausted" in error_str:
            raise HTTPException(
                status_code=429,
                detail="Our plant AI is resting right now due to high community traffic. Please try again in a little bit!"
            )
        if "PlantNet" in error_str or "Plant identification service" in error_str or isinstance(e, (httpx.TimeoutException, httpx.RequestError)):
            return JSONResponse(
                status_code=200,
                content={"success": False, "detail": error_str},
            )
        return JSONResponse(
            status_code=200,
            content={
                "success": False,
                "detail": "Plant identification is temporarily unavailable. Please try again later.",
            },
        )

# ==================== ROOT AND HEALTH ENDPOINTS ====================


@app.get("/")
async def root():
    return {
        "message": "Leafy Herb API",
        "status": "running",
        "version": "1.0.0",
        "endpoints": {
            "herbs": "/api/herbs/search",
            "identify": "/api/identify",
            "weather": "/api/weather",
            "trivia": "/api/trivia",
            "garden": "/garden"
        }
    }


@app.get("/health")
async def health_check():
    return {"status": "healthy", "timestamp": datetime.now().isoformat()}

# ==================== HERB DATABASE COMPATIBILITY ====================
# These endpoints maintain compatibility with the frontend expectations


@app.get("/herbs")
async def get_all_herbs():
    """Get all herbs from the database"""
    if herb_database and hasattr(herb_database, 'get_all'):
        return herb_database.get_all()

    # Return empty list if no database available
    return []


@app.get("/herbs/{herb_id}")
async def get_herb_by_id(herb_id: int):
    """Get a herb by ID"""
    if herb_database and hasattr(herb_database, 'get_by_id'):
        herb = herb_database.get_by_id(herb_id)
        if herb:
            return herb

    raise HTTPException(status_code=404, detail="Herb not found")


@app.get("/herbs/search")
async def search_herbs_by_name(q: str = ""):
    """Search herbs by name"""
    if len(q.strip()) < 1:
        return {"results": [], "count": 0}

    if herb_database and hasattr(herb_database, 'search'):
        results = herb_database.search(q)
        return {"results": results, "count": len(results)}

    return {"results": [], "count": 0}


@app.post("/herbs/identify")
async def identify_herb_endpoint(file: UploadFile = File(...)):
    """Identify herb from image - wrapper for /api/identify"""
    return await identify_herb(file)


@app.get("/herbs/{herb_id}/details")
async def get_herb_details_by_id(herb_id: int):
    """Get detailed herb information"""
    if herb_database and hasattr(herb_database, 'get_by_id'):
        herb = herb_database.get_by_id(herb_id)
        if herb:
            # Add growing conditions if available
            conditions = await get_growing_conditions(herb_id)
            return {**herb, "growing_conditions": conditions}

    raise HTTPException(status_code=404, detail="Herb not found")

# ==================== STARTUP ====================

if __name__ == "__main__":
    import uvicorn
    import socket

    def get_local_ip():
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("8.8.8.8", 80))
            ip = s.getsockname()[0]
            s.close()
            return ip
        except Exception:
            return "127.0.0.1"

    local_ip = get_local_ip()
    print("=" * 60)
    print("Leafy Herb API Server")
    print("=" * 60)
    print(f"Local:     http://localhost:8000")
    print(f"Network:   http://{local_ip}:8000")
    print(f"Access from phone using Network URL")
    print(f"API Docs:  http://localhost:8000/docs")
    print("=" * 60)

    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8000,
        reload=True,
        log_level="info"
    )
