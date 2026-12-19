; Ganchos del instalador de Toolbox (NSIS de Tauri).

; Windows guarda los iconos en caché según la ruta del programa: al cambiar el icono de la app,
; los accesos directos del escritorio y del menú Inicio seguían mostrando el antiguo. Tras instalar
; o actualizar, se avisa al Explorador de que los iconos han cambiado y se refresca su caché.
!macro NSIS_HOOK_POSTINSTALL
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, p 0, p 0)'
  ${If} ${FileExists} "$SYSDIR\ie4uinit.exe"
    nsExec::Exec '"$SYSDIR\ie4uinit.exe" -show'
    Pop $0
  ${EndIf}
!macroend
