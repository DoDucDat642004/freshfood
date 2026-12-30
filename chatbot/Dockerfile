FROM python:3.10-slim
WORKDIR /app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY gemini.py ./
COPY templates/index.html templates/
COPY data/database.products.json data/database.categories.json data/database.blogs.json data/database.coupons.json data/
EXPOSE 8000

CMD ["uvicorn", "gemini:app", "--host", "0.0.0.0", "--port", "8000"]
