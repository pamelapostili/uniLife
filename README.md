# Welcome to your Expo app 👋

## UniLife: landing pública y cuentas para exposición

- La ruta `/landing` es la portada pública; `/` la muestra cuando no hay una sesión iniciada.
- Para crear usuarios reales se necesita un proyecto Supabase. Copia `.env.example` a `.env` y rellena sus valores desde la configuración de API del proyecto.
- Ejecuta `sql/empleo.sql` en el SQL Editor de Supabase e importa el catálogo demo con `npm run importar-convenios -- --demo`.
- Después ejecuta `npm run crear-cuentas-exposicion`. El script confirma los correos de prueba y prepara el perfil y horario de la cuenta demo; también agrega favoritos e interés si encuentra los convenios demo. La otra cuenta queda lista para completar durante la exposición.
- Las contraseñas sólo se definen en el `.env` local. La clave administrativa de Supabase se usa exclusivamente en el script de Node; no se comparte ni se configura como variable `EXPO_PUBLIC_*`.

Si todavía no tienes un proyecto Supabase, puedes presentar la landing pública y explorar Empleo con las ofertas de demostración; crear e iniciar sesión en las dos cuentas requiere conectar el proyecto.

This is an [Expo](https://expo.dev) project created with [`create-expo-app`](https://www.npmjs.com/package/create-expo-app).

## Get started

1. Install dependencies

   ```bash
   npm install
   ```

2. Start the app

   ```bash
   npx expo start
   ```

In the output, you'll find options to open the app in a

- [development build](https://docs.expo.dev/develop/development-builds/introduction/)
- [Android emulator](https://docs.expo.dev/workflow/android-studio-emulator/)
- [iOS simulator](https://docs.expo.dev/workflow/ios-simulator/)
- [Expo Go](https://expo.dev/go), a limited sandbox for trying out app development with Expo

You can start developing by editing the files inside the **app** directory. This project uses [file-based routing](https://docs.expo.dev/router/introduction).

## Get a fresh project

When you're ready, run:

```bash
npm run reset-project
```

This command will move the starter code to the **app-example** directory and create a blank **app** directory where you can start developing.

### Other setup steps

- To set up ESLint for linting, run `npx expo lint`, or follow our guide on ["Using ESLint and Prettier"](https://docs.expo.dev/guides/using-eslint/)
- If you'd like to set up unit testing, follow our guide on ["Unit Testing with Jest"](https://docs.expo.dev/develop/unit-testing/)
- Learn more about the TypeScript setup in this template in our guide on ["Using TypeScript"](https://docs.expo.dev/guides/typescript/)

## Learn more

To learn more about developing your project with Expo, look at the following resources:

- [Expo documentation](https://docs.expo.dev/): Learn fundamentals, or go into advanced topics with our [guides](https://docs.expo.dev/guides).
- [Learn Expo tutorial](https://docs.expo.dev/tutorial/introduction/): Follow a step-by-step tutorial where you'll create a project that runs on Android, iOS, and the web.

## Join the community

Join our community of developers creating universal apps.

- [Expo on GitHub](https://github.com/expo/expo): View our open source platform and contribute.
- [Discord community](https://chat.expo.dev): Chat with Expo users and ask questions.
