if ($env:RAZORPAY_KEY_ID) { "Key ID set: " + $env:RAZORPAY_KEY_ID.Substring(0,12) + "..." } else { "Key ID NOT set in this window" }
if ($env:RAZORPAY_KEY_SECRET) { "Secret set" } else { "Secret NOT set in this window" }
$u1=[Environment]::GetEnvironmentVariable("RAZORPAY_KEY_ID","User")
$u2=[Environment]::GetEnvironmentVariable("RAZORPAY_KEY_SECRET","User")
if ($u1) { "User env Key ID saved" } else { "User env Key ID NOT saved" }
if ($u2) { "User env Secret saved" } else { "User env Secret NOT saved" }
