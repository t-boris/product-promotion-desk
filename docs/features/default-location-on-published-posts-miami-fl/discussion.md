# Discussion — Default location on published posts (Miami, FL)

### Answer to Q-001 · 2026-12-17

Что делать, если локацию поставить не получилось (поля нет, Miami нет в подсказках, интерфейс изменился)?

B. Опубликовать без локации и пометить в результате публикации, что локация не поставлена

### Answer to Q-002 · 2026-12-17

На каком уровне должна меняться локация, если нужна не Miami?

C. Глобальная настройка + переопределение на уровне продукта или канала

### Answer to Q-003 · 2026-12-17

На каких платформах ставить локацию?

B. Все поддерживаемые платформы, где в форме поста есть поле локации

### AI updated the requirements · 2026-12-17

DEC-001, DEC-002, DEC-003 written into REQ-002.

### Boris Tsekinovsky · 2026-12-17

2026-12-17, during implementation. Asked: the scope covered only the browser post mission, but most Instagram/Facebook posts go through the API (52 of 69), where a location is a Facebook place id that Meta lets an app search for only after App Review. Answer: «Браузер и API сейчас» → DEC-004. Asked: the layout (Settings card 'Location of posts', non-empty, default Miami, Florida; product Edit field under Website address; channel Settings field only on Instagram and Facebook channels; 'Location: …' or 'Not attached' with the reason on the post's result). Answer: «Да, так» → DEC-005.
