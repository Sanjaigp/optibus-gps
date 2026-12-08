/*
 * OptiBus ESP32 + NEO-6M GPS Tracker Firmware
 * -------------------------------------------
 * Hardware wiring:
 *   NEO-6M TX -> ESP32 GPIO16 (UART2 RX)
 *   NEO-6M RX -> ESP32 GPIO17 (UART2 TX)
 *   NEO-6M VCC -> 3.3V / 5V (check module regulator)
 *   NEO-6M GND -> GND
 *
 * Libraries required (Arduino Library Manager):
 *   - TinyGPSPlus by Mikal Hart
 *   - ArduinoJson (optional, or use snprintf as below)
 *   - Built-in WiFi, WiFiClientSecure, HTTPClient
 */

#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <TinyGPS++.h>

// ================= USER CONFIGURATION =================
const char* WIFI_SSID     = "YOUR_WIFI_SSID";
const char* WIFI_PASSWORD = "YOUR_WIFI_PASSWORD";

// Replace with your deployed HTTPS server endpoint
const char* SERVER_URL    = "https://your-optibus-server.example.com/api/gps";

// Bus identity and per-bus API key (generated in OptiBus Admin)
const char* BUS_NUMBER    = "TN-09-1234";
const char* BUS_API_KEY   = "optibus-key-1234";

// Set to your server's Root CA PEM for strict TLS verification in production.
// Leave nullptr only for local testing with self-signed certificates.
const char* ROOT_CA_PEM   = nullptr;
// ======================================================

static const int GPS_RX_PIN = 16;
static const int GPS_TX_PIN = 17;
static const uint32_t GPS_BAUD = 9600;
static const unsigned long SEND_INTERVAL_MS = 3000;
static const int BUFFER_CAPACITY = 100;

struct GpsPoint {
  double lat;
  double lng;
  double speedKmh;
  double heading;
  bool fix;
};

TinyGPSPlus gps;
HardwareSerial gpsSerial(2);

GpsPoint offlineBuffer[BUFFER_CAPACITY];
int bufferHead = 0;
int bufferTail = 0;
int bufferCount = 0;

unsigned long lastSendMs = 0;

void pushBuffer(const GpsPoint& pt) {
  if (bufferCount == BUFFER_CAPACITY) {
    // Drop oldest point when ring buffer is full
    bufferHead = (bufferHead + 1) % BUFFER_CAPACITY;
    bufferCount--;
  }
  offlineBuffer[bufferTail] = pt;
  bufferTail = (bufferTail + 1) % BUFFER_CAPACITY;
  bufferCount++;
}

bool sendPointOverHttps(const GpsPoint& pt) {
  if (WiFi.status() != WL_CONNECTED) return false;

  WiFiClientSecure client;
  if (ROOT_CA_PEM != nullptr) {
    client.setCACert(ROOT_CA_PEM);
  } else {
    client.setInsecure();
  }

  HTTPClient https;
  if (!https.begin(client, SERVER_URL)) {
    return false;
  }

  https.addHeader("Content-Type", "application/json");
  https.addHeader("x-api-key", BUS_API_KEY);
  https.setTimeout(5000);

  char payload[256];
  snprintf(
    payload,
    sizeof(payload),
    "{\"busNumber\":\"%s\",\"lat\":%.6f,\"lng\":%.6f,\"speedKmh\":%.1f,\"heading\":%.1f,\"fix\":%s}",
    BUS_NUMBER,
    pt.lat,
    pt.lng,
    pt.speedKmh,
    pt.heading,
    pt.fix ? "true" : "false"
  );

  int statusCode = https.POST((uint8_t*)payload, strlen(payload));
  https.end();

  // Accept 2xx or 422 (valid delivery with fix=false rejected by server)
  return (statusCode >= 200 && statusCode < 300) || statusCode == 422;
}

void flushOfflineBuffer() {
  while (bufferCount > 0 && WiFi.status() == WL_CONNECTED) {
    if (!sendPointOverHttps(offlineBuffer[bufferHead])) {
      break;
    }
    bufferHead = (bufferHead + 1) % BUFFER_CAPACITY;
    bufferCount--;
  }
}

void ensureWifiConnected() {
  if (WiFi.status() == WL_CONNECTED) return;
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 8000) {
    delay(250);
  }
}

void setup() {
  Serial.begin(115200);
  gpsSerial.begin(GPS_BAUD, SERIAL_8N1, GPS_RX_PIN, GPS_TX_PIN);
  ensureWifiConnected();
  Serial.println("[OptiBus ESP32] Initialized");
}

void loop() {
  while (gpsSerial.available() > 0) {
    gps.encode(gpsSerial.read());
  }

  unsigned long now = millis();
  if (now - lastSendMs >= SEND_INTERVAL_MS) {
    lastSendMs = now;
    ensureWifiConnected();
    flushOfflineBuffer();

    bool hasFix = gps.location.isValid() && gps.location.age() < 5000;
    GpsPoint pt;
    pt.lat = hasFix ? gps.location.lat() : 0.0;
    pt.lng = hasFix ? gps.location.lng() : 0.0;
    pt.speedKmh = (hasFix && gps.speed.isValid()) ? gps.speed.kmph() : 0.0;
    pt.heading = (hasFix && gps.course.isValid()) ? gps.course.deg() : 0.0;
    pt.fix = hasFix;

    if (!sendPointOverHttps(pt)) {
      pushBuffer(pt);
      Serial.printf("[OptiBus ESP32] Offline - buffered (%d/%d)\n", bufferCount, BUFFER_CAPACITY);
    } else {
      Serial.printf("[OptiBus ESP32] Sent fix=%d lat=%.6f lng=%.6f spd=%.1f\n",
                    pt.fix, pt.lat, pt.lng, pt.speedKmh);
    }
  }
}
