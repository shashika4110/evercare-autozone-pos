FROM --platform=linux/arm64 maven:3.9.9-eclipse-temurin-21-alpine AS build
WORKDIR /app
COPY pom.xml .
RUN mvn -q -B dependency:go-offline
COPY src ./src
RUN mvn -q -B -DskipTests package

FROM --platform=linux/arm64 eclipse-temurin:21-jre-alpine
WORKDIR /app
RUN apk add --no-cache postgresql17-client || apk add --no-cache postgresql-client
COPY --from=build /app/target/*.jar app.jar
ENV JAVA_OPTS="-XX:+UseSerialGC -Xms128m -Xmx256m -XX:MaxMetaspaceSize=110m"
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "exec java -Dspring.profiles.active=cloud $JAVA_OPTS -jar /app/app.jar"]