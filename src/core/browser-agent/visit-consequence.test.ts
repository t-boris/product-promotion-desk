import { describe, expect, it } from 'vitest'
import { addressMeans, pressMeans, type ConsequenceKind, type ControlFacts } from './visit-consequence'

const control = (role: string, name: string, more: Partial<ControlFacts> = {}): ControlFacts => ({ role, names: [name], hint: '', submits: false, form: 'none', href: null, ...more })
const button = (name: string, more: Partial<ControlFacts> = {}): ConsequenceKind | null => pressMeans(control('button', name, more))
const link = (name: string, href = 'https://site.example/page'): ConsequenceKind | null => pressMeans(control('link', name, { href }))

describe('a press the owner must allow', () => {
  it.each<[ConsequenceKind, string[]]>([
    ['buy', ['Buy', 'Buy now', 'Pay $45', 'Pay', 'Order', 'Place order', 'Checkout', 'Check out', 'Check-out', 'Book now', 'Book a visit', 'Reserve a table', 'Add to cart', 'ADD TO BAG', 'Donate', 'Start free trial', 'Upgrade']],
    ['buy', ['Купить', 'Купить в один клик', 'Оплатить 3 500 ₽', 'Заказать', 'Заказ', 'Оформить заказ', 'В корзину', 'Забронировать', 'Записаться', 'Записаться на приём']],
    ['buy', ['Comprar', 'Comprar ahora', 'Pagar', 'Reservar', 'Reserva ahora', 'Añadir al carrito', 'Pedir cita', 'Finalizar compra']],
    ['buy', ['Купити', 'Оплатити', 'Сплатити', 'Замовити', 'Забронювати', 'Записатися', 'Додати до кошика']],
    ['publish', ['Publish', 'Post', 'Send', 'Send message', 'Share', 'Reply', 'Leave a review', 'Опубликовать', 'Отправить', 'Отправить заявку', 'Оставить отзыв', 'Поделиться', 'Publicar', 'Enviar', 'Enviar mensaje', 'Надіслати', 'Відправити', 'Опублікувати']],
    ['delete', ['Delete', 'Delete account', 'Remove', 'Remove item', 'Close my account', 'Cancel my booking', 'Cancel subscription', 'Удалить', 'Удалить аккаунт', 'Отменить запись', 'Eliminar', 'Borrar', 'Cancelar la reserva', 'Видалити', 'Скасувати замовлення']],
    ['submit', ['Submit', 'Subscribe', 'Sign up', 'Sign-up', 'Signup', 'Register', 'Create account', 'Create an account', 'Confirm', 'Apply', 'Apply now', 'Save', 'Join', 'Log out', 'Logout', 'Sign out', 'Request a quote']],
    ['submit', ['Подписаться', 'Зарегистрироваться', 'Регистрация', 'Создать аккаунт', 'Подтвердить', 'Подать заявку', 'Сохранить', 'Выйти', 'Выход', 'Suscribirse', 'Regístrate', 'Crear cuenta', 'Confirmar', 'Cerrar sesión', 'Підписатися', 'Зареєструватися', 'Підтвердити', 'Вийти']]
  ])('%s: %j', (kind, names) => {
    expect(names.map((name) => [name, button(name)])).toEqual(names.map((name) => [name, kind]))
  })

  it('reads the label for a screen reader as well as the text, whichever says it', () => {
    expect(pressMeans(control('button', '', { names: ['→', 'Send message'] }))).toBe('publish')
    expect(pressMeans(control('button', '', { names: ['Pay now', 'Continue'] }))).toBe('buy')
  })

  it('reads what the code calls a button that has no name', () => {
    expect(pressMeans(control('button', '', { hint: 'btn btn-checkout' }))).toBe('buy')
    expect(pressMeans(control('button', '', { hint: 'deleteItem' }))).toBe('delete')
    expect(pressMeans(control('button', '', { hint: 'icon-menu' }))).toBeNull()
  })

  it('asks before a form is sent, whatever its button is called', () => {
    for (const name of ['Continue', 'Go', 'OK', 'Далее', '', 'Choose a date', '14']) expect(button(name, { submits: true, form: 'other' }), name).toBe('submit')
    expect(pressMeans(control('input:submit', 'Weiter', { submits: true, form: 'other' }))).toBe('submit')
    expect(pressMeans(control('input:image', '', { submits: true, form: 'other' }))).toBe('submit')
    expect(button('Continue', { form: 'other' })).toBe('submit')
  })

  it('a link that ends something or is a deed by its address', () => {
    for (const name of ['Log out', 'Sign out', 'Выйти', 'Cerrar sesión', 'Вийти', 'Unsubscribe', 'Delete my account']) expect(link(name), name).not.toBeNull()
    expect(link('Exit', 'https://site.example/account/logout')).toBe('submit')
    expect(link('Add', 'https://site.example/?add-to-cart=12')).toBe('buy')
    expect(link('×', 'https://site.example/cart?action=delete&id=4')).toBe('delete')
    for (const name of ['Buy now', 'Book now', 'Pay', 'Sign up', 'Записаться', 'Купить']) expect(link(name), name).not.toBeNull()
  })

  it('an item of a list that is an order', () => {
    expect(pressMeans(control('menuitem', 'Log out'))).toBe('submit')
    expect(pressMeans(control('option', 'Delete'))).toBe('delete')
  })
})

describe('a press that needs no question', () => {
  it('the ordinary controls of a site', () => {
    const names = [
      'Choose a date', 'Services', 'Prices', 'Menu', 'Open menu', 'Close', 'Next', 'Previous month', 'December 14', '14', '10:30', '10:30 AM', 'Show more', 'Read more', 'Details', 'Search', 'Gallery', 'Our team', 'FAQ', 'Play video', 'Accept cookies', 'Accept all cookies', 'Reject cookies', 'English',
      'Order history', 'My orders', 'Track order', 'Sort by price', 'Order by date', 'Apply filters', 'Remove filter', 'Clear selection', 'Blog post', 'View post', 'Show comments', 'Previous post', 'Booking', 'Bookings', 'Payment methods', 'Bookkeeping', 'Postcards', 'Sender', 'Saved', 'Reorder', 'How to order', 'Exit full screen', 'Sign in', 'Log in', 'Deleted scenes', 'Save 20%',
      'Выбрать дату', 'Услуги', 'Цены', 'Подробнее', 'Показать ещё', 'История заказов', 'Мои записи', 'Как заказать', 'Применить фильтры', 'Записи блога', 'Войти', 'Оплата и доставка', 'Доставка', 'Закрыть', 'Отмена',
      'Elegir fecha', 'Servicios', 'Precios', 'Mis pedidos', 'Historial de pedidos', 'Ver más', 'Iniciar sesión', 'Ordenar por precio', 'Обрати дату', 'Послуги', 'Ціни', 'Історія замовлень', 'Детальніше', 'Увійти'
    ]
    expect(names.filter((name) => button(name) !== null)).toEqual([])
  })

  it('a link to another page', () => {
    const names = ['Order history', 'Services', 'Book club', 'Our blog: how we post every day', 'Read the post', 'Shipping and payment', 'Read how to pay with a card on delivery in our stores', 'Contact', 'About', 'Sign in', 'Gift cards', 'Заказы', 'Pedidos', 'Замовлення']
    expect(names.filter((name) => link(name) !== null)).toEqual([])
    expect(link('Item', 'https://site.example/orders/1234')).toBeNull()
    expect(link('Guide', 'https://site.example/blog/how-to-delete-old-polish')).toBeNull()
  })

  it('a search and a filter', () => {
    expect(button('Search', { submits: true, form: 'search' })).toBeNull()
    expect(button('Go', { submits: true, form: 'search' })).toBeNull()
    expect(button('Delete', { submits: true, form: 'search' })).toBe('delete')
  })

  it('what only helps to fill a form', () => {
    const names = ['Choose a date', '14', 'December 14', '10:30', 'Next month', 'Show', 'Close', '×', '+', 'Выбрать время', '14 декабря', 'Elegir fecha', 'Monday, December 14']
    expect(names.filter((name) => button(name, { form: 'other' }) !== null)).toEqual([])
    expect(pressMeans(control('input:text', 'Send a message', { form: 'other' }))).toBeNull()
    expect(pressMeans(control('checkbox', 'I agree to receive news and subscribe to the letter', { form: 'other' }))).toBeNull()
    expect(pressMeans(control('option', 'Classic manicure', { form: 'other' }))).toBeNull()
  })
})

describe('an address that is a deed', () => {
  it('is told from a page', () => {
    expect(addressMeans('https://site.example/logout')).toBe('submit')
    expect(addressMeans('https://site.example/account/sign-out.php')).toBe('submit')
    expect(addressMeans('https://site.example/items/4/delete')).toBe('delete')
    expect(addressMeans('https://site.example/cart/add/55')).toBe('buy')
    expect(addressMeans('https://site.example/newsletter?unsubscribe=1')).toBe('submit')
    for (const page of ['https://site.example/', 'https://site.example/services', 'https://site.example/blog/remove-gel-polish-at-home/', 'https://site.example/search?q=delete', 'https://site.example/booking']) expect(addressMeans(page), page).toBeNull()
  })
})
