const logo = document.getElementById('logo')

window.evercareDesktop.getAppStatus().then((state) => {
  if (state && state.logoPath) logo.src = state.logoPath
  if (state && state.message) document.getElementById('status').textContent = state.message
})

document.getElementById('retry').addEventListener('click', () => {
  window.evercareDesktop.retryStart()
})

window.addEventListener('evercare-status', (event) => {
  document.getElementById('status').textContent = event.detail
})
