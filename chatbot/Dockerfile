FROM python:3.10-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
EXPOSE 8000

CMD ["uvicorn", "gemini:app", "--host", "0.0.0.0", "--port", "8000"]

# docker build -t chatbot-freshfood .
# docker run -d --name chatbot-app -p 8000:8000 -e GEMINI_API_KEY="xxx" --restart always chatbot-freshfood
