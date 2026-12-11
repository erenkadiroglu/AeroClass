import type { MqttClient } from 'mqtt';

import { MqttDataSource } from '@/services/datasource/mqtt';

/**
 * Mobil uygulamanın MQTT veri kaynağı, tarayıcıya özgü küçük bir ekle birlikte.
 *
 * Bağlantı kurulamamışken veri kaynağı değiştirilirse mqtt.js kapanış sırasında gecikmeli bir
 * "connack timeout" hatası yayabilir; dinleyicisi kalmadığı için tarayıcıda yakalanmamış hata olarak
 * görünür. Mobil dosyaya dokunmamak için istemci, kapatılmadan önce burada sessiz bir hata
 * dinleyicisiyle sarılır.
 */
export class WebMqttDataSource extends MqttDataSource {
  override stop() {
    const client = (this as unknown as { client?: MqttClient }).client;
    super.stop();
    client?.on('error', () => {});
  }
}
