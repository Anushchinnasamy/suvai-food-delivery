Suvai group checkout error fix
1. .\suvai.ps1 stop  and Ctrl+C Vite
2. Extract over suvai-microservices 3, Replace files (do not replace whole folders)
3. Backend rebuild (required): cd backend; mvn -DskipTests install; cd ..
4. .\suvai.ps1 start ; frontend npm run dev ; Ctrl+Shift+R
5. Group order -> Place group order -> Yes, go to checkout
If it still fails, banner now shows exact backend reason + code/status - screenshot that.
