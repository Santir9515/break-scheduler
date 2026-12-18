# Análisis de una semana de logueos reales (lunes a domingo)

Este documento sigue al análisis del miércoles (`ANALISIS-2026-12-16.md`), ahora con los 7 días: `Prueba-Lunes.xlsx` … `Prueba-Domingo.xlsx`. Los archivos tienen datos personales y no se suben al repositorio; aquí solo hay cantidades.

Cómo se emuló:
- La herramienta es `backend/scripts/emular-jornada.js` y usa el algoritmo real de la app.
- El requerido de cada día sale de `Requerido.xlsx`.
- Solo el miércoles trae las columnas de ingreso y salida. Para los otros días se tomó la jornada como horario real.

## Resultado

Faltante total = suma, intervalo por intervalo, de las personas que faltaron para llegar al requerido.

| Día | Presentes | Faltaba gente aun sin breaks | Breaks que se tomaron | App antes (hasta `11d4b29`) | Sin pulido (`5e85af8`) | **App ahora (con pulido)** | Mejor reparto posible |
|---|---|---|---|---|---|---|---|
| Lunes | 154/168 | 1 | 31 | 58 | 40 | **24** | 21 (no baja de 14) |
| Martes | 159/177 | 5 | 6 | 19 | 5 | **5** | 5 |
| Miércoles | 151/171 | 9 | 9 | 25 | 9 | **9** | 9 |
| Jueves | 143/167 | 1 | 9 | 30 | 15 | **6** | 1 |
| Viernes | 154/154 | 1 | 1 | 9 | 1 | **1** | 1 |
| Sábado | 90/90 | 0 | 0 | 0 | 0 | **0** | 0 |
| Domingo | 50/50 | 1 | 2 | 2 | 2 | **1** | 1 |
| **Semana** | | **18** | **58** | **143** | **72** | **46** | **entre 31 y 38** |

- **La app ahora iguala o mejora los breaks que se tomaron, todos los días.** En la semana deja 46 personas de faltante contra 58: el lunes 24 contra 31, el jueves 6 contra 9 y el domingo 1 contra 2.
- **En 5 de los 7 días llega al óptimo.** El martes, el miércoles y el viernes, el faltante que queda es gente que no estaba: faltaba aun sin breaks. El sábado no queda faltante, y el domingo queda el único que no se podía evitar.
- **El lunes** el óptimo está entre 14 y 21. Hay almuerzos de 35 y 40 minutos que tocan 2 intervalos, y con ellos el cálculo exacto no puede probar el valor justo.
- **El jueves** la app queda en 6 contra 1 posible. El plan se arma la noche anterior y cuenta a los 24 que después faltaron; durante el día solo se corrige en parte.

## Qué cambió en la app

1. **`5e85af8`: anticipar a los que todavía no entraron.** Al asignar y reasignar en vivo, la app cuenta también a los que entran más tarde. Antes, cada salida corría los breaks al primer horario porque los intervalos siguientes parecían vacíos. Además, un break solo se mueve si el horario nuevo es mejor.
2. **Pulido del plan de la noche anterior (`planBreaks`).** El plan se armaba en una sola pasada, en orden de entrada. Así, el primero elegía sin saber que alguien que venía después tenía un único horario posible, y quedaban dos en break juntos donde no sobraba gente. Ahora, después de esa pasada, cada uno vuelve a elegir viendo a todos y cambia solo si mejora. Se repite hasta que nadie cambia, con un máximo de 10 pasadas.

## Lo que se probó y se descartó

- **Reasignar cuando se detecta un ausente**, a los 5 o 15 minutos de su hora de entrada. El jueves empeoró de 6 a 9 y casi duplicó los breaks movidos.
- **Repetir la reasignación varias veces seguidas.** No cambió ningún resultado.

## Efecto secundario: breaks movidos durante el día

Con el plan pulido, la app en vivo mueve menos breaks que la de antes todos los días salvo el miércoles y el jueves, cuando mueve algunos más:

| | Lun | Mar | Mié | Jue | Vie | Sáb | Dom |
|---|---|---|---|---|---|---|---|
| App antes | 63 | 75 | 56 | 52 | 62 | 45 | 30 |
| App ahora | 38 | 63 | 63 | 57 | 27 | 19 | 6 |

Cada movimiento le cambia el horario a un asesor y le llega un aviso. Si molesta en la operación, se puede limitar: por ejemplo, no mover breaks que empiezan en menos de 30 minutos.

## Repetir el análisis

```
cd backend
node scripts/emular-jornada.js --md ../informe.md ../Prueba-Lunes.xlsx ../Prueba-Martes.xlsx ...
```

"Mejor reparto posible" se calcula con un flujo de costo mínimo, que es exacto cuando cada almuerzo toca un solo intervalo, más un ajuste para los almuerzos que tocan 2. Cuando no se puede probar el óptimo, el informe muestra la cota: "no baja de N".
