# Pruebas del algoritmo de breaks con logueos reales (11 al 17/12/2026)

Este documento reúne todas las pruebas con datos reales. Lo que se compara es cómo habría quedado la semana si el algoritmo hubiera decidido los breaks, contra el plan manual que se usó. Continúa los análisis anteriores: `ANALISIS-2026-12-16.md` (miércoles) y `ANALISIS-SEMANA.md` (faltante de la semana).

Los archivos de origen tienen nombres y documentos. No se suben al repositorio; aquí solo hay cantidades:
- `Prueba-{Día}.xlsx`: logueos de cada día, con la columna Break cargada a mano a principio de mes.
- `Requerido.xlsx`: el requerido por intervalo.

## Qué se busca

El cliente (Claro Argentina) pide una cantidad de asesores en cada intervalo de 30 minutos, las 24 horas (48 intervalos). La banda es esta:

| Cumplimiento del intervalo | Resultado |
|---|---|
| Debajo del 90% | Penaliza por defecto |
| Entre 90% y 110% | Sin penalidad (objetivo: 100%) |
| Encima del 110% | Penaliza por exceso |

**Hoy:** los breaks se cargan a mano a principio de mes y no contemplan contingencias: una ausencia, un retiro o un ingreso de más.

**La app:** decide el break de cada asesor a los 30 minutos de entrar (`ASSIGN_DELAY_MINS`), con lo que pasa ese día. Busca el horario que menos afecta el cumplimiento, por defecto y por exceso. Cuando alguien se va, reacomoda los breaks que todavía no empezaron.

## Cómo se emuló

- La herramienta es `backend/scripts/emular-jornada.js` y usa el algoritmo real de la app (`pickBreak`, `estimateBreaks`, `planBreaks`).
- Cada asesor entra y sale a la hora real del archivo. El break se le asigna a los 30 minutos de entrar, y cada salida reacomoda los pendientes, igual que el job de la app.
- Cada intervalo se mide al empezar: cuántos están trabajando, o sea logueados y fuera de su break.

Métricas, sobre los 336 intervalos de la semana:
- **Intervalos al 100%:** trabajando ≥ requerido (la "calidad").
- **Debajo del 90% y encima del 110%:** intervalos que penalizan.
- **Faltante:** suma, intervalo por intervalo, de las personas que faltaron para llegar al 100%.
- **Exceso:** suma de las personas por encima del 110%.
- **Breaks movidos:** cuántas veces se le cambió el horario a un asesor durante el día. A cada uno le llega un aviso.

## Las versiones que se compararon

| Versión | Qué hace |
|---|---|
| Plan manual | La columna Break de los archivos, tal como se tomó |
| App sin estimación (`46a2e84`) | A los 30 minutos asigna el break viendo a los logueados y a los que todavía no entraron. A estos últimos los cuenta trabajando todo el turno, sin break |
| **App con estimación (esta versión)** | A los que todavía no entraron les estima un break (`estimateBreaks`), y no mueve breaks que empiezan en menos de 2 horas |

## Resultado de la semana

| Semana (336 intervalos) | Plan manual | App sin estimación | **App con estimación** |
|---|---|---|---|
| Intervalos al 100% | 305 | 304 | **304** |
| Debajo del 90% | 8 | 8 | **8** |
| Encima del 110% | 220 | 223 | **217** |
| Faltante (personas) | 58 | 75 | **56** |
| Exceso sobre el 110% (personas) | 651 | 699 | **647** |
| Breaks movidos | — | 25 | **48** |

Por día (manual → app con estimación):

| Día | Presentes | Al 100% | Debajo del 90% | Encima del 110% | Faltante | Exceso | Movidos |
|---|---|---|---|---|---|---|---|
| Vie 11 | 154/154 | 47 → 47 | 1 → 1 | 38 → 37 | 1 → 1 | 101 → 99 | 8 |
| Sáb 12 | 90/90 | 48 → 48 | 0 → 0 | 46 → 47 | 0 → 0 | 202 → 202 | 0 |
| Dom 13 | 50/50 | 46 → 46 | 2 → 2 | 37 → 37 | 2 → 2 | 87 → 87 | 1 |
| Lun 14 | 154/168 | 34 → 33 | 0 → 0 | 22 → 21 | 31 → 28 | 44 → 40 | 13 |
| Mar 15 | 159/177 | 43 → 44 | 2 → 2 | 28 → 26 | 6 → 5 | 83 → 80 | 8 |
| Mié 16 | 151/171 | 44 → 44 | 3 → 3 | 21 → 21 | 9 → 9 | 52 → 57 | 8 |
| Jue 17 | 143/167 | 43 → 42 | 0 → 0 | 28 → 28 | 9 → 11 | 82 → 82 | 10 |

## Proyección sobre los resultados reales

Los resultados reales de la semana los informó la operación. La proyección les suma la diferencia emulada entre el plan manual y la app:
- **Cumplimiento:** el real × (trabajando con la app ÷ trabajando con el manual).
- **Calidad:** los intervalos al 100% reales, más los que gana o pierde la app.

Los porcentajes de calidad informados cierran sobre 46 intervalos (por ejemplo, 80,4% = 37/46), así que la proyección usa esa misma base.

| Día | Cumplimiento real | Con la app | Calidad real | Con la app |
|---|---|---|---|---|
| Vie 11 | 109,0% | 108,9% | 100% | 100% |
| Sáb 12 | 127,1% | 127,1% | 100% | 100% |
| Dom 13 | 117,7% | 117,7% | 100% | 100% |
| Lun 14 | 102,1% | 101,7% | 80,4% (37) | 78,3% (36) |
| Mar 15 | 104,4% | 103,8% | 78,3% (36) | 80,4% (37) |
| Mié 16 | 107,8% | 107,7% | 97,8% (45) | 97,8% (45) |
| Jue 17 | 107,5% | 107,4% | 87,0% (40) | 84,8% (39) |

La app pierde entre 0 y 0,6 puntos de cumplimiento. Es un efecto de cómo se mide: la app ubica los breaks en punto o y media, y un almuerzo de 35 o 40 minutos que empieza en punto pisa dos inicios de intervalo. Uno cargado a mano a las 10:15 pisa solo uno.

## Conclusiones

1. **Con la app, la semana habría quedado prácticamente igual que con el plan manual, apenas mejor en las penalidades.** Hay 3 intervalos menos encima del 110%, 2 personas menos de faltante y 4 menos de exceso. Hay un intervalo al 100% menos, porque el lunes pierde uno, el martes gana uno y el jueves pierde uno.
2. **El plan manual de esa semana ya estaba cerca del mejor reparto posible.** Con información perfecta del día, el mejor reparto deja un faltante de entre 31 y 38 personas en la semana, y casi toda la diferencia está en el lunes (entre 14 y 21) y el jueves (1). La app decide sin saber quién va a faltar ni quién se va antes; aun así iguala al manual.
3. **El exceso no se resuelve con breaks.** Aun sin ningún break, 286 de los 336 intervalos quedan encima del 110%: es dotación de más. Para eso están los cupos a auxiliar del panel "Próximas 2 horas" (`46a2e84`).
4. **El valor de la app está en las contingencias.** El manual de esa semana funcionó bien porque se cargó con cuidado. Cuando falta alguien, se retira o entra uno de más, el manual no se entera. La app sí, sin rendir menos que el manual en un día normal.
5. **Con plan del día la app rinde más.** Si se carga el plan la noche anterior (`planDay` con pulido), `ANALISIS-SEMANA.md` mide 46 personas de faltante en la semana, contra 58 del manual.

## Lo que cambió en la app con estas pruebas

1. **Estimación del break de los que todavía no entraron (`estimateBreaks`, `withEstimates`).**
   - Antes se los contaba trabajando todo el turno. Así, los intervalos donde después iban a salir a break se veían con gente de sobra, y la app mandaba ahí también a los que ya estaban.
   - Ahora se les estima un break, en orden de entrada y viendo a todos. Si tenían un break planificado, se conserva salvo que haya uno estrictamente mejor.
   - Se usa al asignar, al reasignar y en la proyección del panel "Próximas 2 horas".
   - **Efecto:** el faltante de la semana baja de 75 a 60, y los intervalos encima del 110% de 223 a 219.
2. **No mover breaks que empiezan en menos de 2 horas (`REASSIGN_LEAD_MINS = 120`).**
   - Con la estimación, moverlos hasta el último minuto no mejoraba nada y cambiaba el horario 161 veces en la semana.
   - Con el límite de 2 horas fueron 48 movimientos, unos 7 por día, y el resultado quedó igual o mejor.

| Límite para mover un break | Faltante | Encima del 110% | Exceso | Movidos en la semana |
|---|---|---|---|---|
| Sin límite | 60 | 219 | 656 | 161 |
| 30 min | 60 | 219 | 653 | 152 |
| 60 min | 59 | 218 | 647 | 121 |
| 90 min | 56 | 217 | 645 | 64 |
| **120 min (elegido)** | **56** | **217** | **647** | **48** |
| 180 min | 57 | 218 | 648 | 6 |
| No mover nunca | 57 | 218 | 648 | 0 |

## Lo que se probó y se descartó

- **Reasignar cuando se detecta un ausente**, a los 5 o 15 minutos de su hora de entrada. El jueves empeoró y casi duplicó los breaks movidos. Está en `ANALISIS-SEMANA.md`.
- **Repetir la reasignación varias veces seguidas.** No cambió ningún resultado.
- **Una estimación por minuto, compartida por todos los eventos de ese minuto.** Dio 56 de faltante en lugar de 60 sin el límite, pero la diferencia sale del orden de los eventos y no es una mejora real. La app calcula la estimación en cada asignación.
- **Pulir la estimación con varias pasadas (`planBreaks`) en cada evento.** Tardaba más de 25 minutos para la semana, y la estimación de una sola pasada ya alcanza.

## Repetir las pruebas

```
cd backend
node scripts/emular-jornada.js --md ../informe.md --json ../resultado.json \
  ../Prueba-Viernes.xlsx ../Prueba-Sabado.xlsx ../Prueba-Domingo.xlsx ../Prueba-Lunes.xlsx \
  ../Prueba-Martes.xlsx ../Prueba-Miercoles.xlsx ../Prueba-Jueves.xlsx
```

- El escenario `app30` es la app con estimación y límite de 2 horas. Para cambiar el límite se usa `LEAD=<minutos>`.
- Para agregar variantes al mismo informe: `VARIANTES='{"sinEstimar":{"estimar":false,"lead":0},"lim60":{"lead":60}}'`.
- `--json` deja cada intervalo de cada escenario, con requerido y trabajando, para calcular la banda.
- La semana completa tarda varios minutos, casi todo en el cálculo del mejor reparto posible.
