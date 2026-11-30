# Ametis Amiens

Los próximos autobuses de la red **Ametis** (Amiens Métropole, Francia) en Gladys: tiempos de espera en sus paradas, retrasos, cancelaciones y alertas de tráfico.

La integración lee los **datos abiertos** de la red publicados en [transport.data.gouv.fr](https://transport.data.gouv.fr/datasets/ametis) (Licence Ouverte 2.0): los horarios teóricos (GTFS), corregidos por el tiempo real (GTFS-RT). Sin cuenta ni clave de API. Los horarios se descargan una vez al día y se guardan en el volumen `/data` del contenedor; el tiempo real se lee en cada actualización.

## Instalación

1. En Gladys, abra **Integraciones** y luego la tienda de integraciones externas.
2. Busque **Ametis Amiens** y haga clic en **Instalar**.
3. Espere a que arranque el contenedor: la integración aparece en la lista.

## Configuración

1. En la pestaña **Configuración**, use la acción **Buscar una parada**: escriba un nombre («Gare du Nord», «Hôtel de Ville»…). Cada andén aparece con su **código**, sus líneas y sus destinos. Una parada es un andén, es decir, un **sentido de circulación**: elija el que va en su dirección.
2. Escriba los códigos en el campo **Paradas**, separados por comas (p. ej. `1045, 128`).
3. Opcional:
   - **Líneas**: conservar solo algunas líneas (p. ej. `N1, N2`); vacío = todas;
   - **Aviso «bus inminente»**: minutos antes de la salida para el disparador «Bus inminente» (5 por defecto);
   - **Umbral de retraso**: retraso a partir del cual se activa el disparador «Bus con retraso» (5 minutos por defecto);
   - **Intervalo de actualización**: de 30 a 600 segundos (60 por defecto).
4. Guarde. La acción **Probar los datos de Ametis** comprueba que los datos son accesibles. Un código de parada desconocido se indica en el estado de conexión.

## Dispositivos

Vaya a **Descubrimiento** para añadir los dispositivos:

- **un dispositivo por parada seguida** («Ametis Gare du Nord quai A (1045)»):
  - _Next departure_: minutos hasta el próximo bus;
  - _Next line_: línea y destino del próximo bus (p. ej. `N1 → ETOUVIE`);
  - _Delay of the next departure_: su retraso en minutos (negativo si va adelantado);
  - _Following departure_: minutos hasta el bus siguiente;
  - _Next departures_: las tres próximas salidas en una línea de texto;
- **Ametis network**: número de alertas de tráfico activas y título de la última.

Los autobuses cancelados se omiten en estos valores. Las salidas sin datos en tiempo real usan la hora teórica.

## Escenas y paneles

### Disparadores

- **Bus inminente**: un bus saldrá de una parada seguida dentro del número de minutos configurado. Variables: parada, línea, destino, minutos, hora de salida, retraso.
- **Bus con retraso**: un bus lleva al menos el retraso configurado. Variables: parada, línea, destino, retraso, hora de salida, hora prevista.
- **Bus cancelado**: un viaje se cancela o el bus no pasará por la parada. Variables: parada, línea, destino, hora prevista.
- **Nueva alerta de tráfico**: Ametis publica una nueva incidencia. Variables: línea, título, descripción, líneas afectadas, efecto (`detour`, `no_service`…). Las alertas ya activas al arrancar la integración no activan nada.

Cada disparador se filtra por **parada** y por **línea**, y se activa **una sola vez por salida**.

### Acciones

- **Actualizar las salidas**: vuelve a leer el tiempo real al momento. Salidas: número de próximas salidas, número de alertas.
- **Obtener el próximo bus**: para una parada (y una línea, opcional), devuelve línea, destino, minutos, retraso, hora y una **frase lista** en el idioma elegido («Línea N1 hacia ETOUVIE en 4 min (17:32)»), para enviarla por mensaje o hacer que la lea un altavoz.

Ejemplo: «los días laborables a las 7:40, obtener el próximo bus en mi parada y enviarme la frase».

### Widget

**Próximos buses**: las próximas salidas (línea, destino, hora, retraso, cancelación) de una parada elegida o de todas las paradas seguidas, la espera del próximo bus, la última alerta de tráfico y un botón **Actualizar**.

## Ayuda

¿Una pregunta o un problema? Pregunte en el [foro de la comunidad Gladys](https://community.gladysassistant.com) o abra una issue en el [repositorio de GitHub](https://github.com/prohand/gladys-ametis-amiens/issues).
