import os
import google.generativeai as genai
from dotenv import load_dotenv
import json
from fastapi import HTTPException

load_dotenv()
genai.configure(api_key=os.getenv("GEMINI_API_KEY"))

model = genai.GenerativeModel('gemini-3.5-flash')


async def fetch_herb_info(herb_name: str, language: str = "en") -> str:
    normalized = str(language or "en").lower()
    if normalized == "nd":
        target_language = "Ndebele"
    elif normalized == "sh":
        target_language = "Shona"
    else:
        target_language = "English"
    prompt = (
        f"Provide a structured summary of the culinary and medicinal uses of {herb_name}. "
        f"Write the answer entirely in {target_language}. "
        "Include its common names in English, Shona, and Ndebele. "
        "Focus on traditional Southern African herbal preparation methods, such as boiling leaves for teas, "
        "steam inhalation, or local poultices. "
        "Do not include text like 'As an AI language model' or any disclaimers. "
        "Do not include markdown headings, bold text, bullet markers, or any other formatting characters. "
        "Keep the response clear, practical, and easy for everyday users to understand."
    )
    response = await model.generate_content_async(prompt)
    return response.text
