# Veil — #BuildHybridAI Hackathon Demo — Teleprompter

## 01-problem (The Problem) [0.0s - 16.3s, 16.27s]

You get a lab report, a loan agreement or a rental contract. You don't understand it, and you can't paste it into a cloud chatbot, because it has your name, your Aadhaar, your account number. So you stay confused, or you hand over your privacy. Veil fixes that.

## 02-how-it-works (How Veil Works) [16.3s - 31.2s, 14.88s]

Veil is a privacy-first document explainer built on Firebase AI Logic's hybrid SDK. It redacts your document on your device first, then explains it with Gemini Nano locally, and uses the cloud only if you allow it, and only on redacted text.

## 03-redaction (Local Redaction) [31.2s - 42.2s, 11.04s]

This is a sample lab report with fake data. Before any model sees it, the name, phone number and Aadhaar are masked on my device. If something is wrongly masked, I can fix it right here.

## 04-offline-on-device (Offline On-Device Inference) [42.2s - 62.0s, 19.82s]

Now the important part. I disconnect the network, and click Explain. Gemini Nano, running inside Chrome, gives me a plain-language summary, the abnormal values, red flags and questions to ask my doctor, fully offline. The privacy receipt shows exactly what happened: on-device model, zero bytes left this device.

## 05-cloud-consent (Cloud Fallback with Consent) [62.0s - 80.3s, 18.29s]

Long documents don't fit on a small on-device model, so Veil can fall back to the cloud, but never silently. This consent screen shows the exact redacted text that would be sent. I approve, and the receipt now shows the cloud model ran, how many bytes left the device, and that names and numbers stayed masked.

## 06-engineering (Engineering & Security) [80.3s - 101.8s, 21.46s]

Under the hood: the hybrid SDK routes between on-device and cloud, Remote Config tunes limits with safe, clamped defaults, App Check protects the API, and optional history uses Anonymous Auth and Firestore with strict rules, storing only redacted explanations. It's open source under Apache 2.0, with automated tests and CI.

## 07-close (Close) [101.8s - 108.4s, 6.62s]

Veil makes private documents understandable without giving up your privacy. Try it at the link below. Thank you.
