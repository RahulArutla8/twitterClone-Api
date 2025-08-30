const express = require('express')
const app = express()
app.use(express.json())

const bcrypt = require('bcrypt')
const jwt = require('jsonwebtoken')
const secretKey = 'dwgwdwhwdlihwdilhdwhdwhidwhdwhoh'

const {open} = require('sqlite')
const sqlite3 = require('sqlite3')

const path = require('path')
const dbPath = path.join(__dirname, 'twitterClone.db')

let db = null

const initializeDatabaseServer = async () => {
  try {
    db = await open({
      filename: dbPath,
      driver: sqlite3.Database,
    })
    app.listen(3000, () => {
      console.log('Server running at 3000')
    })
  } catch (error) {
    console.log(`db-error:${error.message}`)
    process.exit(1)
  }
}

initializeDatabaseServer()

//Registartion Api
app.post('/register/', async (request, response) => {
  const {username, password, name, gender} = request.body

  //Scenario-1 Check if username already exits
  const checkUserNameQuery = `SELECT * FROM USER WHERE username= '${username}';`
  const userNameFound = await db.get(checkUserNameQuery)
  if (userNameFound !== undefined) {
    response.status(400)
    response.send('User already exists')
  }

  //Scenario-2 Check for password length , it should be > 6 char
  else if (password.length < 6) {
    response.status(400)
    response.send('Password is too short')
  }

  //Scenario-3 Successful registration of the registrant
  else {
    const hashedPassword = await bcrypt.hash(password, 10) // Here 10 is no of salt rounds.
    const addNewUserQuery = `INSERT INTO USER
       (name,username,password,gender)
       VALUES
       ('${name}','${username}','${hashedPassword}', '${gender}');`

    await db.run(addNewUserQuery)
    response.status(200)
    response.send('User created successfully')
  }
})

//Login Api
app.post('/login/', async (request, response) => {
  const {username, password} = request.body

  //Scenario-1 Check if user doesn't have a Twitter account
  const checkUserNameQuery = `SELECT * FROM USER WHERE username= '${username}';`
  const userNameFound = await db.get(checkUserNameQuery)
  if (userNameFound === undefined) {
    response.status(400)
    response.send('Invalid user')
  } else {
    const isPasswordMatched = await bcrypt.compare(
      password,
      userNameFound.password,
    )
    //Scenario-3 Successful login of the user
    if (isPasswordMatched) {
      const payLoad = {username: username}
      const jwtToken = await jwt.sign(payLoad, secretKey)
      console.log(jwtToken)
      response.status(200)
      response.send({jwtToken: jwtToken})
    }
    //scenario-2 If the user provides an incorrect password
    else {
      response.status(400)
      response.send('Invalid password')
    }
  }
})

//a middleware to authenticate the JWT token.
const authenticateJwtToken = async (request, response, next) => {
  const authorization = request.headers.authorization
  if (authorization !== undefined) {
    const jwtToken = authorization.split(' ')[1]
    await jwt.verify(jwtToken, secretKey, (error, payLoad) => {
      if (error) {
        response.status(401)
        response.send('Invalid JWT Token')
      } else {
        request.username = payLoad.username
        next()
      }
    })
  } else {
    response.status(401)
    response.send('Invalid JWT Token')
  }
}

//Api-3 Returns the latest tweets of people whom the user follows.
// Return 4 tweets at a time
app.get(
  '/user/tweets/feed/',
  authenticateJwtToken,
  async (request, response) => {
    const username = request.username

    const getUserIdQuery = `SELECT user_id FROM user WHERE username = '${username}';`
    const user = await db.get(getUserIdQuery)

    const getFeedTweetsQuery = `
    SELECT tweet.tweet, tweet.date_time AS dateTime, user.username
    FROM tweet
    JOIN user ON tweet.user_id = user.user_id
    WHERE tweet.user_id IN (
      SELECT following_user_id 
      FROM follower 
      WHERE follower_user_id = ${user.user_id}
    )
    ORDER BY tweet.date_time DESC
    LIMIT 4;
  `

    const feedTweets = await db.all(getFeedTweetsQuery)
    response.send(feedTweets)
  },
)

//Api-4 Returns the list of all names of people whom the user follows
app.get('/user/following/', authenticateJwtToken, async (request, response) => {
  const username = request.username
  const getUserIdQuery = `Select user_id FROM USER WHERE username='${username}';`
  const userId = await db.get(getUserIdQuery)
  const getFollowersQuery = `SELECT user.name
      FROM follower
      INNER JOIN user ON follower.following_user_id = user.user_id
      WHERE follower.follower_user_id = ${userId.user_id};`
  const following = await db.all(getFollowersQuery)
  response.send(following)
})

//Api-5 Returns the list of all names of people who follows the user
app.get('/user/followers/', authenticateJwtToken, async (request, response) => {
  const username = request.username
  const getUserIdQuery = `Select user_id FROM USER WHERE username='${username}';`
  const userId = await db.get(getUserIdQuery)
  const getFollowersQuery = `
  SELECT user.name
  FROM follower
  INNER JOIN user ON follower.follower_user_id = user.user_id
  WHERE follower.following_user_id = ${userId.user_id};
`
  const followers = await db.all(getFollowersQuery)
  response.send(followers)
})

//Api-6 returns the tweets of other users who are followed by the user;
app.get(
  '/tweets/:tweetId/',
  authenticateJwtToken,
  async (request, response) => {
    const {tweetId} = request.params
    const username = request.username
    const getUserIdQuery = `Select user_id FROM USER WHERE username='${username}';`
    const userData = await db.get(getUserIdQuery)
    if (!userData) {
      return response.status(401).send('Invalid User')
    }
    const getTweetsOfFollowingUsers = `SELECT tweet.tweet, 
  (SELECT COUNT(like_id) FROM like WHERE tweet_id=tweet.tweet_id) AS likes,
  (SELECT COUNT(reply_id) FROM reply WHERE tweet_id=tweet.tweet_id) AS replies,
  tweet.date_time AS dateTime
  FROM follower INNER JOIN tweet ON follower.following_user_id=tweet.user_id
  WHERE follower.follower_user_id= ${userData.user_id} AND tweet.tweet_id=${tweetId};
  `
    const [tweetsOfFollowingUsers] = await db.all(getTweetsOfFollowingUsers)

    if (tweetsOfFollowingUsers === undefined) {
      return response.status(401).send('Invalid Request')
    } else {
      response.send(tweetsOfFollowingUsers)
    }
  },
)

//Api-7 If the user requests a tweet of a user he is following, return the list of usernames who liked the tweet
app.get(
  '/tweets/:tweetId/likes/',
  authenticateJwtToken,
  async (request, response) => {
    const {tweetId} = request.params
    const username = request.username
    const getUserIdQuery = `Select * FROM USER WHERE username='${username}';`
    const userData = await db.get(getUserIdQuery)

    const toKnowWhoLikesTweetQuery = `SELECT user.username 
    FROM follower 
    INNER JOIN tweet ON follower.following_user_id = tweet.user_id 
    INNER JOIN like ON tweet.tweet_id = like.tweet_id 
    INNER JOIN user ON like.user_id = user.user_id 
    WHERE follower.follower_user_id = ${userData.user_id} 
    AND tweet.tweet_id = ${tweetId};`

    const result = await db.all(toKnowWhoLikesTweetQuery)
    if (result.length === 0) {
      response.status(401)
      response.send('Invalid Request')
    } else {
      const likedPersonsArray = []
      for (let each of result) {
        likedPersonsArray.push(each.username)
      }
      response.send({likes: likedPersonsArray})
    }
  },
)

//API-8 To get the replies of a tweet following by the user
app.get(
  '/tweets/:tweetId/replies/',
  authenticateJwtToken,
  async (request, response) => {
    const {tweetId} = request.params
    const username = request.username
    const toKnowFollowerUserId = `SELECT * FROM user WHERE username LIKE '${username}';`
    const userData = await db.get(toKnowFollowerUserId)

    const toGetRepliesOfATweetQuery = `
      SELECT user.name, reply.reply
      FROM follower
      INNER JOIN tweet ON follower.following_user_id = tweet.user_id
      INNER JOIN reply ON tweet.tweet_id = reply.tweet_id
      INNER JOIN user ON reply.user_id = user.user_id
      WHERE follower.follower_user_id = ${userData.user_id}
        AND tweet.tweet_id = ${tweetId};
      `
    /*SELECT user.name, reply.reply: This specifies the columns to retrieve: the name of the user who replied and the reply content itself.

    FROM follower: Start from the follower table that tracks which users follow which other users.

    INNER JOIN tweet ON follower.following_user_id = tweet.user_id: Join the tweet table to get tweets posted by users followed by the logged-in user; matching the user being followed to the tweet's author.

    INNER JOIN reply ON tweet.tweet_id = reply.tweet_id: Join the reply table to find replies to those tweets by matching tweet IDs.

    INNER JOIN user ON reply.user_id = user.user_id: Join the user table to get the names of the users who made those replies.

    WHERE follower.follower_user_id = ${userData.user_id}: Filter so the logged-in user is the follower, limiting data to tweets by people the logged-in user follows.

    AND tweet.tweet_id = ${tweetId}: Further filter to only replies for the specific tweet identified by tweetId.
    */
    const result = await db.all(toGetRepliesOfATweetQuery)
    if (result.length === 0) {
      response.status(401)
      response.send('Invalid Request')
    } else {
      response.send({replies: result})
    }
  },
)

//API-9 Returns a list of all tweets of the user
app.get('/user/tweets/', authenticateJwtToken, async (request, response) => {
  const username = request.username

  const getUserByUsernameQuery = `
    SELECT * FROM user 
    WHERE username LIKE '${username}';
  `
  const userData = await db.get(getUserByUsernameQuery)

  const getUserTweetsQuery = `
    SELECT 
      tweet,
      (
        SELECT COUNT(like_id)
        FROM like
        WHERE tweet_id = tweet.tweet_id
      ) AS likes,
      (
        SELECT COUNT(reply_id)
        FROM reply
        WHERE tweet_id = tweet.tweet_id
      ) AS replies,
      date_time AS dateTime
    FROM tweet 
    WHERE user_id = ${userData.user_id};
  `

  const result = await db.all(getUserTweetsQuery)
  response.send(result)
})

//Api-10 Returns a list of all tweets of the user
app.post('/user/tweets/', authenticateJwtToken, async (request, response) => {
  const {tweet} = request.body
  const username = request.username

  const getUserByUsernameQuery = `
    SELECT * FROM user 
    WHERE username LIKE '${username}';
  `
  const userData = await db.get(getUserByUsernameQuery)

  const date = new Date()
  const neededDateTime = date.toISOString().slice(0, 19).replace('T', ' ')

  const createTweetQuery = `
    INSERT INTO tweet(tweet, user_id, date_time) 
    VALUES ('${tweet}', ${userData.user_id}, '${neededDateTime}');
  `

  await db.run(createTweetQuery)
  response.send('Created a Tweet')
})

//API-11
app.delete(
  '/tweets/:tweetId/',
  authenticateJwtToken,
  async (request, response) => {
    const {tweetId} = request.params
    const username = request.username
    const toKnowFollowerUserId = `SELECT * FROM user WHERE username LIKE '${username}';`
    const userData = await db.get(toKnowFollowerUserId)

    const isIttHisTweetCheckQuery = `SELECT * FROM tweet WHERE user_id=${userData.user_id} 
    AND tweet_id=${tweetId};`
    const result = await db.all(isIttHisTweetCheckQuery)
    if (result.length === 0) {
      response.status(401)
      response.send('Invalid Request')
    } else {
      const toDeleteTweetQuery = `DELETE FROM tweet 
        WHERE tweet.user_id=${userData.user_id} AND tweet_id=${tweetId};`
      await db.run(toDeleteTweetQuery)
      response.send('Tweet Removed')
    }
  },
)

module.exports = app
