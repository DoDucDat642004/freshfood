## How to Run with Docker (Recommended)

**Step 1: Build the Docker Image**
Open your terminal in the project folder and run:
`docker build -t chatbot-freshfood .`

**Step 2: Run the Container**
Replace `your_api_key_here` with your actual Gemini API Key:
`docker run -d --name chatbot-app -p 8000:8000 -e GEMINI_API_KEY="your_api_key_here" --restart always chatbot-freshfood`

**Step 3: Test the AI Assistant**
Open your browser and visit: `http://localhost:8000/`
