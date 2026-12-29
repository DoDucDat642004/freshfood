"""Expose local port 3000 over an explicit opt-in ngrok tunnel."""

import logging
import os
import time

from pyngrok import ngrok

logger = logging.getLogger(__name__)


def main() -> None:
    token = os.environ.get("NGROK_AUTH_TOKEN", "").strip()
    if not token:
        raise RuntimeError("Set NGROK_AUTH_TOKEN before starting the public tunnel.")

    logging.basicConfig(level=logging.INFO)
    ngrok.set_auth_token(token)
    public_url = ngrok.connect(3000, "http")
    logger.info("Public URL: %s/home", public_url.public_url)

    try:
        while True:
            time.sleep(1)
    except KeyboardInterrupt:
        ngrok.kill()


if __name__ == "__main__":
    main()
