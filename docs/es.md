# Harman Luxury Audio

Controle los streamers de red **Harman Luxury Audio** — **Arcam Radia ST5 /
ST60**, y los streamers **JBL Synthesis** y **Mark Levinson** de la misma
plataforma — desde Gladys, **100 % en local**: lo que suena, volumen,
silencio, reproducir / pausa / siguiente, aleatorio y repetición, encendido y
reposo.

> Esta integración no está afiliada a Harman, Arcam, JBL ni Mark Levinson.
> **Desarrollada sin el hardware: sus comentarios son bienvenidos.** Sigue la
> API local que comparten estos streamers (StreamUnlimited StreamSDK), tal
> como la lee la integración de Home Assistant, y respuestas reales grabadas
> en otro dispositivo StreamSDK; díganos qué funciona y qué no en su modelo.

## Presentación

La integración habla con cada streamer a través de su API JSON local
(`https://<dirección>/api`, un certificado que el streamer firma él mismo). No
necesita cuenta ni nube.

Deberían funcionar: Arcam Radia ST5 y ST60 (los modelos con los que se hizo la
integración de Home Assistant), los streamers JBL Synthesis y Mark Levinson de
la misma plataforma Harman Luxury Audio. Otros dispositivos StreamSDK (Hegel,
por ejemplo) suelen responder a la misma API: también se encuentran.

**No confundir con** la integración Harman Kardon (`gladys-harman-kardon`),
que controla los receptores AV Harman Kardon con otro protocolo.

## Requisitos

- Gladys Assistant **5.3.0** o posterior (widget Música de Gladys 5.3).
- El streamer en la misma red que Gladys, o accesible desde ella (una
  dirección fija ayuda cuando está en otra red).

## Configuración

### Encontrar los streamers

Abra la pestaña **Descubrir** de la integración: se listan los streamers que
responden en su red (SSDP, como los encuentra Home Assistant); añada los que
desee. La acción **Buscar streamers** hace lo mismo e indica qué respondió.

### Campos de configuración

- **Direcciones de los streamers (opcional)**: direcciones IP o nombres de
  host, separados por comas, para un streamer que el descubrimiento no
  alcanza (VLAN, otra subred).
- **Idioma de los nombres y mensajes**: nombres de las funciones de los
  streamers añadidos a partir de ahora (Gladys los conserva una vez añadidos),
  y mensajes de comandos y escenas. Francés por defecto.

### Acciones

- **Buscar streamers**: busca ahora en la red y lista los streamers. Falla (en
  rojo) cuando nada responde, o cuando una dirección configurada no contesta.
- **Probar una dirección**: consulta una dirección e indica qué streamer
  responde en ella.

## Lo que hace cada streamer

### Reproducción y volumen

- **Estado de reproducción**: reproduciendo, en pausa, detenido (o cargando);
  modificable: reproducir, pausa, detener.
- **Reproducir**, **Pausa**, **Anterior**, **Siguiente**: botones para las
  escenas.
- **Volumen** en porcentaje (el rango propio del streamer, de 0 a 99 en un
  Arcam, se convierte en ambos sentidos), **Silencio**.
- **Posición** (modificable: un salto), **Aleatorio**, **Repetir** (no, todo,
  una pista) — cuando la fuente los permite.

La fuente en uso decide lo que se puede hacer por la red, como en la página
web del streamer: **detener funciona siempre**; una radio en directo no tiene
pausa, así que la pausa la detiene; un flujo en pausa se reanuda (Spotify
Connect con su propia reanudación); **pasar a la siguiente suele estar
reservado a la aplicación que reproduce** (Spotify Connect, AirPlay). Gladys
lo indica cuando un comando no está permitido, en lugar de fingir. Nada que
reanudar tras detener: inicie la música desde la aplicación.

### Encendido y reposo

**Encendido / reposo** indica si el streamer está encendido o en reposo de
red. Modificarlo pide al streamer que se despierte o entre en reposo; algunos
firmwares lo rechazan (la integración de Home Assistant lo encontró de solo
lectura en su ST5): Gladys lo indica entonces, use el mando a distancia.

### Títulos y fuente

**Título**, **Artista**, **Álbum**, **Carátula**, **Duración** y **Fuente**: el
servicio que reproduce (Spotify, AirPlay, Chromecast, TIDAL, radio por
Internet...). Nada cargado, o en reposo: los textos se vacían.

## Reproductor Música de Gladys 5.3

Añada el widget **Música** de Gladys a un panel y elija el streamer: muestra
la carátula, el título, el artista y el álbum, la barra de progreso, y los
controles reproducir / pausa / siguiente / anterior, aleatorio, repetición,
silencio y volumen. Una radio en directo no tiene duración: la barra muestra
«directo». Sin navegación, cola ni búsqueda: la API StreamSDK usada aquí no
los ofrece.

## Widget

El widget **Harman Luxury** de la integración muestra lo que reproduce un
streamer, su estado, su fuente y su volumen en directo, con los botones
anterior, reproducir/pausa, siguiente y silencio (cada grupo se oculta en los
ajustes del widget). En reposo ofrece **Encender**. Muestra el nombre dado en
Gladys.

## Disparadores de escena

- **Harman Luxury: nueva pista**: un streamer empieza otra pista (o una radio
  muestra otra canción). Variables: streamer, título, artista, álbum, fuente.
  Pausa y reanudación no lo disparan, ni la primera pista vista tras el
  arranque de la integración.
- **Harman Luxury: fuente cambiada**: un streamer reproduce desde otra fuente
  (Spotify después de AirPlay, la radio después de Spotify...). Variables:
  streamer, nueva fuente, fuente anterior.

Iniciar o detener la reproducción y el reposo son estados del dispositivo:
use las funciones **Estado de reproducción** y **Encendido / reposo** en los
disparadores de escena de Gladys.

## Acción de escena

**Variar el volumen Harman Luxury**: lleva el volumen a un nivel de forma
gradual, en 0 a 90 segundos (dos pasos por segundo como máximo), quitando
antes el silencio. Un volumen ajustado a mano mientras tanto detiene la
variación.

## Ejemplos de escenas

- Despertar: a las 7:00, llevar el streamer del dormitorio de 5 a 35 en 90
  segundos.
- Hora de dormir: a las 23:00, bajar el salón a 0 en 60 segundos y luego
  poner su estado de reproducción en «detenido».
- Cuando AirPlay empieza en el streamer (fuente cambiada), encender el enchufe
  del amplificador.

## Actualización y tráfico de red

La integración consulta ella misma cada streamer añadido: cada 5 segundos
durante la reproducción, cada 15 segundos en otro caso, cada 30 segundos en
reposo, cada minuto mientras no responde, y dos veces justo después de un
comando. Una lectura son unas seis pequeñas peticiones en su red local, una
tras otra. Nada sale de su red, salvo las carátulas de los servicios de
streaming, leídas en sus servidores.

## Solución de problemas

- **Nada en Descubrir**: ejecute **Probar una dirección** con la dirección IP
  del streamer (su aplicación o su router la indican) y añádala en la
  configuración.
- **«No responde»**: compruebe que el streamer está enchufado y conectado a la
  red; en reposo profundo (no el reposo de red) no responde en absoluto.
- **«... no permite este comando»**: Spotify Connect, AirPlay y otras fuentes
  reservan pasar a la siguiente (y más) a su aplicación; úsela.
- **Más detalles**: configure `LOG_LEVEL=debug` en la integración.

## Límites

- Desarrollada sin el hardware, a partir de la integración de Home Assistant y
  de las respuestas grabadas de otro dispositivo StreamSDK: díganos lo que ve.
- Sin selección de entrada (la API usada aquí no da la lista de entradas), ni
  navegación, cola o búsqueda.
- Encendido / reposo por la red según el firmware.
- Una carátula mayor de lo que acepta el núcleo (300 KB) se reduce en la
  integración.
